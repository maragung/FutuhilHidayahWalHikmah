# CHANGES — Perbaikan Komprehensif (Audit Keamanan, Keuangan, UX, Infrastruktur)

Branch: `fix/audit-comprehensive` (basis: `main`)

Dokumen ini merangkum seluruh perbaikan hasil audit mendalam. Lihat bagian
"Catatan Migrasi & Breaking Changes" di bawah sebelum deploy.

---

## 1. Keamanan & Autentikasi

### 1.1 Bypass token captcha → autentikasi (KRITIS — tertutup)
- `src/lib/auth.js`: semua token sesi kini membawa klaim `typ: 'auth'`;
  `verifyAuth()` menolak token tanpa klaim tersebut.
- `src/lib/captcha.js`: secret captcha DIPISAH dari secret auth
  (`CAPTCHA_SECRET`, default diturunkan dari `sha256(JWT_SECRET + ':captcha')`).
  Token captcha dan token sesi tidak bisa saling dipertukarkan.
- Teruji runtime: token captcha dipakai sebagai `Authorization: Bearer` kini ditolak 401.

### 1.2 Kode captcha bocor di payload JWT (KRITIS — tertutup)
- Kode captcha TIDAK PERNAH lagi dikirim sebagai plaintext di payload token.
  Kini payload hanya berisi `codeHash` (HMAC-SHA256) + `jti` + `exp`.
- Kode captcha kini 6 karakter (dulu 3), dibangkitkan `crypto.randomInt`
  (dulu `Math.random`), verifikasi timing-safe.
- Dua halaman publik yang mati karena validasi "6 karakter" vs kode 3 karakter
  kini konsisten (captcha 6, validasi UI 6).

### 1.3 Brute force login & endpoint sensitif (KRITIS — tertutup)
- `POST /api/auth/login`: rate limit 10/15 menit per IP + lockout per-username
  (5 gagal → 15 menit).
- `GET /api/captcha`: rate limit 30/menit per IP (teruji runtime: menit ke-30 → 429).
- `PUT /api/admin/pin` (verifikasi PIN): rate limit 10/15 menit.
- `GET /api/publik/santri/[nik]`: rate limit 20/15 menit (anti enumerasi NIK).
- `POST /api/saran`: rate limit 5/15 menit (anti spam).

### 1.4 Kredensial default & backdoor (KRITIS — tertutup)
- `src/lib/seed.js`: kredensial super-admin TIDAK lagi hardcode. Baca dari env
  `BOOTSTRAP_ADMIN_PASSWORD` + `BOOTSTRAP_ADMIN_PIN` (wajib di produksi; refuse
  bila kosong). Default dev-only dengan warning tegas.
- `POST /api/admin` (admin baru): PIN wajib diisi 6 digit (default `123456` dihapus).
- `migrate.js`: blok mass-set PIN default `123456` untuk admin lama DIHAPUS.
- `GET|POST /api/dev/audit`: DEV_SECRET kini wajib di SEMUA mode (dulu: mode
  development tanpa DEV_SECRET = terbuka total). Hasil `raw:true` disanitasi
  (password, pin, smtp_pass tidak pernah dikembalikan).

### 1.5 Pengambilalihan akun senyap via field `pin` (KRITIS — tertutup)
- `PUT /api/admin/[id]`: field `pin` dihapus dari allowedFields — PIN target
  tidak bisa ditimpa oleh admin lain.
- Perubahan `akses`/`jabatan`/`is_active` kini mewajibkan `verify_pin`
  (PIN si PELAKU). UI Kelola Akses ikut disesuaikan (mengirim `verify_pin`).
- `DELETE /api/admin/[id]`: akun Developer hanya bisa dihapus/nonaktifkan oleh
  sesama Developer (`isSuperAdmin` dipakai). Pimpinan tidak bisa melumpuhkan
  akun Developer.

### 1.6 Kebocoran hash password/PIN via export & dev-audit (KRITIS — tertutup)
- `GET|POST /api/export/database`: `Admin.findAll` kini exclude
  `password`/`pin`; export terenkripsi kini memakai scrypt + salt per-file
  (dulu sha256(password) tanpa salt), password minimal 8 karakter.
- Format file terenkripsi naik versi (v2). Catatan: berkas v1 lama (bila ada di
  luar repo) tidak dapat dibuka oleh alat baru — regenerate dari export baru.

### 1.7 Sesi basi & admin nonaktif (TINGGI — tertutup)
- `verifyAuth()` kini me-re-fetch data Admin dari DB di setiap request:
  menolak admin yang telah dihapus/dinonaktifkan, dan menggunakan `jabatan` +
  `akses` TERKINI (bukan snapshot JWT 7-30 hari).
- Konsekuensi: semua token lama (tanpa klaim `typ`) otomatis logout setelah
  deploy — user web dan aplikasi mobile TPQ Link perlu login ulang SEKALI.

### 1.8 Lain-lain keamanan
- `src/proxy.js` (BARU, pengganti `middleware.js` sesuai konvensi Next 16):
  halaman `/admin/*` tanpa cookie sesi → redirect ke login (dengan `?redirect=`).
  Dukungan `?redirect=` di halaman login (hanya path internal, anti open-redirect).
- `next.config.js`: CSP penuh, CORS multi-origin benar (echo hanya origin
  terdaftar, `Vary: Origin`), header kustom diizinkan
  (`x-idempotency-key`, `x-client-timezone`, `x-cron-secret`).
- `/api/publik/santri/[nik]`: menambah `metode_bayar` pada riwayat (mengisi
  kolom "Metode" di cek-pembayaran yang selama ini kosong).

## 2. Logika Keuangan / Ledger (akar bug "edit pengeluaran" berulang)

### 2.1 Modul ledger tunggal (BARU: `src/lib/ledger.js`)
Semua penulisan jurnal kini lewat satu modul dengan kontrak tegas:
- `postJournal(t, {...})` — entry ORIGINAL/ADJUSTMENT/REVERSAL dengan
  `source_table`/`source_id`/`entry_type` baru, validasi nominal integer > 0.
- `adjustSource(t, {...delta...})` — penyesuaian bertanggal ekonomi transaksi
  (bukan `new Date()` server).
- `reverseAllForSource(t, {...})` — pembalikan berdasarkan ENTRI JURNAL yang
  benar-benar ada (bukan nominal tabel sumber), otomatis tidak melakukan apa-apa
  untuk transaksi yang tidak pernah masuk kas (mis. SPP belum lunas).
- `updateSourceDate(t, {...})` — perubahan tanggal sumber menyinkronkan
  `tgl_transaksi` jurnal tanpa menyentuh saldo.

### 2.2 Skema jurnal diperkuat
- `JurnalKas` + kolom `source_table`, `source_id`, `entry_type` + index
  (`referensi_kode`, `(source_table, source_id, entry_type)`,
  `(tgl_transaksi, jenis)`).
- `src/lib/migrate.js`: ADD COLUMN idempoten + backfill best-effort (ADJ-/REV-
  prefix → tautan sumber) + 10 index performa (jurnal, infak, pengeluaran,
  logs, backup_log, santri). Loop `MODIFY COLUMN` massal ke semua tabel
  DIHAPUS; mass-set PIN default DIHAPUS.

### 2.3 Bug kas aktif yang diperbaiki
- **Edit pengeluaran** (bug utama 10 commit): komentar "No journal adjustment
  needed" dihapus — perubahan nominal & tanggal kini otomatis menulis entri
  penyesuaian via ledger; tanggal invalid → 400 (dulu silent-ignore).
- **Double-count pelunasan parsial SPP**: dua blok `if` yang bisa dobel
  diganti SATU rumus `delta = (akanMasukKas ? newNominal : 0) −
  (sudahMasukKas ? oldNominal : 0)` — menangani parsial→lunas,
  lunas→belum_lunas (kini dibalik dari kas), dan ubah nominal.
- **DELETE pembayaran belum_lunas mengurangi kas**: kini hanya membalik entri
  jurnal yang benar-benar ada (belum_lunas tidak pernah masuk kas → tidak dibalik).
- **ADJ infak/pembayaran-lain bertanggal `new Date()`**: kini bertanggal
  ekonomi transaksi (bug "jurnal muncul di bulan salah" tertutup).
- **Flag `gabung_saldo_utama` dibaca ulang saat hapus**: kini reversal hanya
  terjadi bila entri ORIGINAL memang ada (semantik dibekukan saat pembuatan).
- Validasi nominal rupiah: integer positif (>0) di POST/PUT pengeluaran, infak,
  pembayaran-lain, SPP (dulu 0/NaN/pecahan bisa lolos).
- `findByPk` di PUT/DELETE keuangan kini `transaction + lock: LOCK.UPDATE`
  (anti race double-reversal).
- `createBackup` setelah commit dibungkus try/catch (tidak lagi 500 palsu
  padahal transaksi berhasil).
- `GET /api/dana`: `is_consistent` hardcode `true` DIHAPUS — kini hasil
  rekonsiliasi NYATA (`src/lib/reconcile.js`); total SPP tahun hanya yang
  benar-benar masuk kas; field baru `piutang_spp` (tunggakan belum lunas).
- `GET /api/jurnal`: akses kini via policy (Developer, Pimpinan, Bendahara) —
  Bendahara akhirnya bisa melihat buku kas; sort/filter seragam `tgl_transaksi`.
- Cleanup jurnal: snapshot `createBackup` + `Log` sebelum hapus; gate
  Developer+PIN tetap.

### 2.4 RBAC server-side (BARU: `src/lib/policy.js` + `src/lib/policy-guard.js`)
- Matriks `admins.akses` kini benar-benar DIVALIDASI SERVER di semua endpoint
  keuangan, export, jurnal, cleanup, dana (via `requirePermission`).
- `policy.js` = konstanta murni + `can()` (client-safe, dipakai sidebar &
  Kelola Akses); `policy-guard.js` = guard server-only.
- Fallback `ROLE_DEFAULTS` per jabatan bila akses belum dikonfigurasi.
- `/api/export` kini butuh izin `export_data` (Pengajar tidak bisa lagi
  mengekspor NIK/jurnal).
- UI Kelola Akses menghasilkan efek nyata; daftar modul dinamis dari policy
  (menyertakan alumni, absensi, notifikasi_email, kelola_admin, cleanup_jurnal).

### 2.5 Cron integritas (BARU: `/api/cron/db-check`)
- Endpoint terlindungi `CRON_SECRET` (404 bila env kosong): menjalankan
  rekonsiliasi + deteksi duplikat SPP + orphan. Terdaftar di `vercel.json`
  (setiap hari 04:00 WIB).

## 3. Frontend / UX

- **Beranda**: form cek pembayaran duplikat dihapus → kartu ajakan + link ke
  `/cek-pembayaran` (satu implementasi, bukan dua yang menyimpang).
- `/cek-pembayaran`: NIK dimasking `3204••••••••1234` + toggle lihat penuh;
  kolom Metode terisi; cabang "Tidak Aktif" diganti banner status jelas.
- **Sidebar admin**: menu difilter via `can()` dari policy (bukan hardcode
  `PENGAJAR_ALLOWED_PATHS`); menu baru **Absensi** dan **Notifikasi Email**;
  redirect default ke menu pertama yang diizinkan.
- **Halaman Absensi BARU** (`/admin/absensi`): presensi per tanggal, 4 status
  (hadir/sakit/izin/alpha), tandai semua hadir, pencarian, ringkasan + persen
  kehadiran, simpan batch dengan PIN (backend sudah ada, kini punya UI).
- **Kuitansi PDF BARU**: `GET /api/pembayaran/[id]/kuitansi` (jsPDF) — kop TPQ,
  rincian, terbilang, tanda tangan kasir; tombol "Kuitansi" per baris di
  halaman Bayar.
- Prestasi: `window.confirm` diganti `ConfirmDialog` ber-PIN; API PUT/DELETE
  kini mewajibkan PIN (konsisten dengan modul lain).
- `ConfirmDialog` akhirnya dipakai; semua input PIN seragam 6 digit
  (maxLength/inputMode/pattern/filter non-digit) di SELURUH halaman.
- `alert()` di halaman Saran diganti banner inline.
- Dropdown santri di Pembayaran Lain: `limit=500` + pencarian (dulu terpotong 50).
- Halaman yatim `/admin/export-database` DIHAPUS (duplikat Kelola Admin).
- `console.log` debug respons API di halaman Pengeluaran dihapus.
- Dead code `setDeepLink` di halaman Akun dibersihkan.

## 4. Infrastruktur / DB / Konfigurasi

- **Dependencies**: `@faker-js/faker` & `file-saver` dihapus (tidak terpakai);
  `xlsx` 0.18.5 → 0.20.3 dari CDN SheetJS (menutup CVE-2023-30533 &
  CVE-2024-22363).
- **`db.js`**: `DB_POOL_MAX` env (default 5, dari 10) + konstanta `DB_NAME`
  tunggal — 4 nilai default berbeda antar file disatukan
  (db/backup/restore/migration kini satu sumber).
- **79 panggilan `await sequelize.authenticate()`** per-request dihapus dari
  44 route (SELECT 1 ceremonial per request).
- **Backup** (`src/lib/backup.js`):
  - Password DB tidak pernah lagi muncul di command/log; `spawn` array-args
    (bebas injeksi shell) + `MYSQL_PWD` env.
  - Backup manual kini merekonstruksi **foreign key** dan **index/unique**
    dari information_schema (dulu: FK & constraint hilang total saat restore —
    sumber orphan/duplikat yang dideteksi db-check).
  - Serialisasi DATETIME zona +07:00 (dulu UTC → geser 7 jam saat restore).
- **Restore** (`src/lib/restore.js`): parser SQL yang menghormati kutip dan
  komentar; SEMUA statement dalam SATU transaksi, error pertama → rollback +
  exit(1) (fail-closed, dulu lanjut-saat-error).
- **Email**: `smtp_pass` di tabel `email_servers` kini terenkripsi
  AES-256-GCM (`EMAIL_ENC_KEY`, default diturunkan dari JWT_SECRET;
  backward-kompatibel dengan baris plaintext lama). Komentar palsu "disimpan
  terenkripsi" kini jadi kenyataan. Route email-server kini menulis
  `createBackup` (perubahan kredensial ter-audit) dan tidak pernah
  mengembalikan password.
- **`vercel.json`**: region `sin1` (dekat Indonesia), cron harian db-check.
- **`.env.example`**: `DB_NAME` disatukan + dokumentasi env baru
  (`BOOTSTRAP_*`, `CAPTCHA_SECRET`, `EMAIL_ENC_KEY`, `CRON_SECRET`, `DB_POOL_MAX`).
- `next.config.js`: CSP + CORS lihat 1.8.
- Hapus santri yang masih punya pembayaran → DITOLAK 400 (pakai "Luluskan"
  agar riwayat keuangan utuh); penghapusan kini atomik dalam transaksi.
- PUT santri: allowlist field eksplisit (mass-assignment ditutup).
- Dokumen per-insiden (DEBUG_PENGELUARAN.md dkk) dipindah ke `docs/archive/`.

---

## Catatan Migrasi & Breaking Changes (WAJIB DIBACA)

1. **Semua sesi logout sekali** setelah deploy (token lama tanpa klaim `typ`
   tidak diterima). User web & aplikasi mobile harus login ulang.
2. **Env baru** (lihat `.env.example`):
   - Produksi WAJIB: `JWT_SECRET` (sudah ada), dan saat bootstrap pertama:
     `BOOTSTRAP_ADMIN_PASSWORD` + `BOOTSTRAP_ADMIN_PIN` (untuk `db:seed`).
   - Disarankan: `CRON_SECRET` (mengaktifkan `/api/cron/db-check` di Vercel),
     `EMAIL_ENC_KEY` (kunci enkripsi smtp_pass, terpisah dari JWT_SECRET),
     `CAPTCHA_SECRET` (opsional), `DB_POOL_MAX` (opsional, default 5).
3. **Jalankan `npm install`** (xlsx pindah ke CDN SheetJS) lalu
   **`npm run db:migrate`** sekali di staging/produksi: menambah kolom
   jurnal (`source_table`, `source_id`, `entry_type`), backfill tautan sumber,
   dan membuat 10 index — semuanya idempoten dan non-destruktif.
4. **Kelola Akses**: perubahan akses/jabatan/status kini meminta PIN ANDA
   sendiri (bukan PIN target); pembuatan admin baru meminta PIN 6 digit.
5. **Hapus santri dengan riwayat pembayaran** kini ditolak — gunakan fitur
   "Luluskan".
6. Akses jurnal kini untuk Bendahara juga (dulu Developer saja); export data
   & laporan kini ditolak untuk role tanpa izin `export_data`.
7. Format file export terenkripsi naik ke v2 (scrypt + salt). File v1 lama
   tidak dibaca alat baru — buat ulang export bila diperlukan.
8. Deploy Vercel berikutnya otomatis memakai region sin1 + cron harian.

## Verifikasi yang telah dilakukan

- `next build` produksi sukses (61 halaman, semua route API + middleware proxy).
- Smoke test runtime: proxy redirect admin → login; captcha 200 + payload hanya
  `codeHash`; token captcha sebagai Bearer → 401; tanpa token → 401;
  rate limit captcha aktif (429 pada permintaan ke-29 dalam 1 menit).
- Verifikasi manual logika: rumus delta SPP tunggal; edit pengeluaran menulis
  penyesuaian jurnal; delete pengeluaran membalik entri jurnal via ledger.

## Yang direkomendasikan berikutnya (belum termasuk perbaikan ini)

- Migrasi state in-memory (rate-limit, lockout login, nonce QR) ke Redis/Upstash
  untuk efektivitas penuh di serverless multi-instance.
- Framework migrasi umzug + CI (lint + build + db-check) + test integrasi.
- Token versioning (`pv`) agar ganti password membatalkan semua sesi;
  migrasi token dari localStorage ke cookie httpOnly.
