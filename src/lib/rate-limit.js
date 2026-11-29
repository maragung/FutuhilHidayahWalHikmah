/**
 * Rate limiter berbasis DATABASE (tabel `rate_limit_hits`).
 *
 * Versi lama memakai Map in-memory — di deployment serverless (Vercel) tiap
 * lambda punya Map sendiri-sendiri sehingga limit TIDAK efektif antar lambda.
 * Sekarang setiap hit dicatat sebagai SATU BARIS di tabel dan dihitung dengan:
 *   COUNT(*) WHERE k = ? AND window_start > (sekarang - windowMs)
 *
 * Strategi pencatatan (dipilih: SELALU INSERT hit dulu, baru dihitung):
 *   1. INSERT baris hit (k, window_start = sekarang, hits = 1).
 *   2. COUNT baris dalam window aktif → allowed = jumlah <= max.
 *   Dipilih urutan "insert dulu" agar kondisi balapan antar-lambda selalu
 *   konservatif — hit yang sedang berjalan ikut terhitung, tidak ada celah
 *   lolos karena hit belum sempat tercatat.
 *
 * Pertumbuhan tabel dibatasi: tiap ~100 panggilan (penghitung modul) baris
 * berumur > 1 jam dihapus (window terpanjang yang dipakai pemanggil hanya
 * 15 menit, jadi retensi 1 jam aman).
 */

import sequelize from '@/lib/db';

const WINDOW_MS    = 15 * 60 * 1000; // 15 menit (default lama)
const MAX_ATTEMPTS = 5;               // max hitungan per window (default lama)

const KEY_MAX_LEN   = 191;             // samakan dengan lebar kolom `k`
const CLEANUP_EVERY = 100;             // bersihkan baris lama tiap ~100 panggilan
const RETENTION_MS  = 60 * 60 * 1000;  // baris lebih tua dari 1 jam dianggap basi

/**
 * Flag per-proses: janji CREATE TABLE IF NOT EXISTS yang sudah berjalan.
 * Belt-and-braces — `npm run db:migrate` (sequelize.sync) juga membuat tabel
 * ini lewat model RateLimitHit, tapi DDL idempoten di sini memastikan
 * deployment tanpa migrate tetap berfungsi.
 * @type {Promise<any>|null}
 */
let tableReadyPromise = null;

/** Penghitung panggilan internal untuk pemicu pembersihan oportunistik. */
let callCount = 0;

/**
 * Pastikan tabel `rate_limit_hits` ada (sekali per proses; idempoten).
 * Gagal → reset janji agar dicoba lagi pada pemanggilan berikutnya.
 */
async function ensureTable() {
  if (!tableReadyPromise) {
    tableReadyPromise = sequelize
      .query(
        'CREATE TABLE IF NOT EXISTS `rate_limit_hits` (\n' +
        '  `id` INT NOT NULL AUTO_INCREMENT,\n' +
        '  `k` VARCHAR(191) NOT NULL,\n' +
        '  `window_start` BIGINT NOT NULL,\n' +
        '  `hits` INT NOT NULL DEFAULT 1,\n' +
        '  PRIMARY KEY (`id`),\n' +
        '  KEY `idx_rate_limit_hits_k_window` (`k`, `window_start`)\n' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
      )
      .catch((error) => {
        tableReadyPromise = null; // gagal → boleh dicoba lagi nanti
        throw error;
      });
  }
  return tableReadyPromise;
}

/**
 * Hapus baris hit berumur lebih dari 1 jam (opportunistik, diabaikan bila gagal).
 * @param {number} now epoch ms
 */
async function cleanupOldRows(now) {
  try {
    await sequelize.query('DELETE FROM rate_limit_hits WHERE window_start < ?', {
      replacements: [now - RETENTION_MS],
    });
  } catch (error) {
    // Pembersihan bersifat oportunistik — kegagalannya tidak boleh memengaruhi
    // hasil pengecekan limit.
    console.error('[rate-limit] Pembersihan baris lama gagal (diabaikan):', error?.message);
  }
}

/**
 * Extract the real client IP from common proxy headers.
 * @param {import('next/server').NextRequest} request
 * @returns {string}
 */
function getClientIp(request) {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    request.headers.get('x-real-ip') ||
    request.headers.get('cf-connecting-ip') || // Cloudflare
    'unknown'
  );
}

/**
 * Kunci endpoint dari URL request — dipakai agar counter antar endpoint
 * tidak saling berbagi/berbenturan.
 * @param {import('next/server').NextRequest} request
 * @returns {string}
 */
function getRouteKey(request) {
  try {
    return new URL(request.url).pathname || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Pastikan key muat di kolom `k` VARCHAR(191). Key pada praktiknya pendek
 * (path + IP); pemotongan hanyalah pengaman terhadap path ekstrem agar
 * INSERT tidak pernah gagal karena key terlalu panjang.
 * @param {string} key
 * @returns {string}
 */
function sanitizeKey(key) {
  return String(key).slice(0, KEY_MAX_LEN);
}

/**
 * Cek hitungan di DB untuk sebuah key (dipakai internal).
 *
 * Urutan tetap: INSERT hit dulu → COUNT dalam window → allowed = count <= max.
 *
 * CATATAN FAIL-OPEN: bila panggilan DB gagal (tabel belum ada, DB mati, dsb.)
 * fungsi mengembalikan { allowed: true } — ketersediaan endpoint diprioritaskan
 * di atas ketatnya limit (setara perilaku lama ketika lambda baru punya Map
 * kosong). Ini trade-off yang disengaja DAN DOKUMENTASIKAN: penyerang yang
 * berhasil menjatuhkan DB sekaligus melemahkan rate limit, tapi login tidak
 * pernah mati gara-gara tabel rate limit. (Kebalikannya, qr-nonce, fail-closed.)
 *
 * @param {string} key
 * @param {number} max
 * @param {number} windowMs
 * @returns {Promise<{ allowed: boolean, remaining?: number, retryAfterSec?: number }>}
 */
async function checkByKey(key, max, windowMs) {
  try {
    await ensureTable();

    const now = Date.now();

    // Pembersihan oportunistik tiap ~CLEANUP_EVERY panggilan agar tabel
    // tidak membengkak di serverless (modul bertahan sepanjang hidup lambda).
    callCount += 1;
    if (callCount % CLEANUP_EVERY === 0) {
      await cleanupOldRows(now);
    }

    // 1) Selalu catat hit ini dulu (walau akhirnya ditolak — konservatif).
    await sequelize.query(
      'INSERT INTO rate_limit_hits (k, window_start, hits) VALUES (?, ?, 1)',
      { replacements: [key, now] }
    );

    // 2) Hitung hit dalam window aktif + ambil hit tertua (untuk Retry-After).
    const rows = await sequelize.query(
      'SELECT COUNT(*) AS jumlah, MIN(window_start) AS tertua FROM rate_limit_hits WHERE k = ? AND window_start > ?',
      { replacements: [key, now - windowMs], type: sequelize.QueryTypes.SELECT }
    );

    const count = Number(rows?.[0]?.jumlah || 0);

    if (count <= max) {
      return { allowed: true, remaining: Math.max(0, max - count) };
    }

    const oldest = Number(rows?.[0]?.tertua || 0);
    const retryAfterSec = oldest > 0
      ? Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
      : Math.ceil(windowMs / 1000);

    return { allowed: false, retryAfterSec };
  } catch (error) {
    // FAIL-OPEN — lihat catatan di JSDoc checkByKey.
    console.error('[rate-limit] DB error — fail-open, permintaan diizinkan:', error?.message);
    return { allowed: true, remaining: max - 1 };
  }
}

/**
 * Check whether the caller is within rate-limit quota (SEKARANG ASYNC —
 * pemanggil wajib `await`).
 *
 * Bentuk lama (dipertahankan agar pemanggil lama — qr-exchange & app-login —
 * hanya perlu ditambah `await`):
 *   await checkRateLimit(request)                      → key = IP,     max 5 / 15 menit
 *   await checkRateLimit(request, 'prefix:key-lain')    → key custom,   max 5 / 15 menit
 *
 * Bentuk baru (opsional):
 *   await checkRateLimit(request, { max, windowMs, key })
 *   - max       : batas hitungan (default 5)
 *   - windowMs  : durasi window dalam ms (default 15 menit)
 *   - key       : kunci eksplisit (default: "<path-endpoint>:<IP>" sehingga
 *                 limit tiap endpoint tidak saling berbagi counter)
 *
 * Semantik key TIDAK berubah dari versi in-memory — hanya penyimpanannya
 * yang kini di DB sehingga berlaku lintas lambda serverless.
 *
 * @param {import('next/server').NextRequest} request
 * @param {string|null|{max?: number, windowMs?: number, key?: string}} [opts]
 * @returns {Promise<{ allowed: boolean, remaining?: number, retryAfterSec?: number }>}
 */
export async function checkRateLimit(request, opts = null) {
  let max = MAX_ATTEMPTS;
  let windowMs = WINDOW_MS;
  let key;

  if (typeof opts === 'string') {
    // Kompatibilitas pemanggil lama (keyOverride string)
    key = opts;
  } else if (opts && typeof opts === 'object') {
    max = opts.max ?? MAX_ATTEMPTS;
    windowMs = opts.windowMs ?? WINDOW_MS;
    key = opts.key ?? `${getRouteKey(request)}:${getClientIp(request)}`;
  } else {
    // Perilaku default lama: key = IP murni (kompatibel dengan resetLimit(ip))
    key = getClientIp(request);
  }

  return checkByKey(sanitizeKey(key), max, windowMs);
}

/**
 * Helper rate-limit berdasarkan key bebas (mis. per-username, per-NIK).
 * Sekarang ASYNC — pemanggil wajib `await`.
 * @param {string} key
 * @param {number} [max]
 * @param {number} [windowMs]
 * @returns {Promise<{ allowed: boolean, remaining?: number, retryAfterSec?: number }>}
 */
export async function rateLimitByKey(key, max = MAX_ATTEMPTS, windowMs = WINDOW_MS) {
  return checkByKey(sanitizeKey(key), max, windowMs);
}

/**
 * Reset the counter for a key (call after successful login to clear penalty).
 * Sekarang ASYNC (menghapus baris hit untuk key tersebut) — best-effort:
 * kegagalan DB hanya dicatat supaya login sukses tetap bisa dikembalikan.
 * @param {string} key
 * @returns {Promise<void>}
 */
export async function resetLimit(key) {
  try {
    await ensureTable();
    await sequelize.query('DELETE FROM rate_limit_hits WHERE k = ?', {
      replacements: [sanitizeKey(key)],
    });
  } catch (error) {
    console.error('[rate-limit] Gagal reset limit (diabaikan):', error?.message);
  }
}
