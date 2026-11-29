/**
 * One-time QR nonce store — berbasis DATABASE (tabel `qr_nonces`).
 *
 * Setiap nonce berlaku 2 menit dan hanya boleh dipakai SEKALI.
 * QR code berisi nonce (bukan JWT token), jadi screenshot QR hanya berguna
 * dalam jendela 2 menit itu atau sampai scan pertama yang sukses.
 *
 * Versi lama memakai Map in-memory — di serverless (Vercel) tiap lambda punya
 * Map sendiri, sehingga nonce yang dibuat di satu lambda tidak dikenali di
 * lambda lain. Sekarang nonce disimpan di DB:
 *   - Yang disimpan adalah HASH SHA-256 nonce (dihitung di sisi MySQL lewat
 *     SHA2(?, 256)); nonce mentah (string 64-hex) TIDAK PERNAH disimpan.
 *   - Jaminan satu-kali pakai via UPDATE atomik:
 *       UPDATE qr_nonces SET used_at = ? WHERE nonce_hash = SHA2(?, 256)
 *         AND used_at IS NULL AND expires_at > ?
 *     HANYA satu panggilan (lintas lambda sekalipun) yang mendapat
 *     affectedRows === 1; sisanya ditolak.
 *
 * CATATAN FAIL-CLOSED: bila DB error saat KONSUMSI nonce, nonce tersebut
 * TIDAK BOLEH lolos → return { valid: false, reason: 'Gagal memverifikasi QR
 * code, coba lagi.' }. Ini kebalikan dari rate-limit yang fail-open: rate
 * limit adalah pengaman kenyamanan (boleh longgar agar login tidak mati),
 * sedangkan nonce adalah gerbang OTENTIKASI — nonce yang tidak bisa
 * diverifikasi pasti ditolak.
 */

import crypto from 'crypto';
import sequelize from '@/lib/db';

const NONCE_TTL_MS       = 2 * 60 * 1000;          // 2 menit
const NONCE_RETENTION_MS = 24 * 60 * 60 * 1000;    // jejak nonce disimpan maks 1 hari
const CLEANUP_EVERY      = 50;                     // bersihkan nonce lama tiap ~50 pembuatan

/**
 * Flag per-proses untuk DDL idempoten (belt-and-braces — `npm run db:migrate`
 * juga membuat tabel ini lewat model QrNonce).
 * @type {Promise<any>|null}
 */
let tableReadyPromise = null;

/** Penghitung pembuatan nonce untuk pemicu pembersihan oportunistik. */
let createCount = 0;

/**
 * Pastikan tabel `qr_nonces` ada (sekali per proses; idempoten).
 * Gagal → reset janji agar dicoba lagi pada pemanggilan berikutnya.
 */
async function ensureTable() {
  if (!tableReadyPromise) {
    tableReadyPromise = sequelize
      .query(
        'CREATE TABLE IF NOT EXISTS `qr_nonces` (\n' +
        '  `nonce_hash` CHAR(64) NOT NULL,\n' +
        '  `admin_id` INT NOT NULL,\n' +
        '  `server_url` VARCHAR(255) NULL,\n' +
        '  `created_at` BIGINT NOT NULL,\n' +
        '  `expires_at` BIGINT NOT NULL,\n' +
        '  `used_at` BIGINT NULL,\n' +
        '  PRIMARY KEY (`nonce_hash`),\n' +
        '  KEY `idx_qr_nonces_expires_at` (`expires_at`)\n' +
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
 * Create a new one-time nonce tied to a specific admin + serverUrl.
 * Sekarang ASYNC (menyimpan baris hash nonce ke DB) — pemanggil wajib `await`.
 *
 * Bila penyimpanan ke DB gagal, error DILEMPAR (fail-closed): lebih baik
 * endpoint qr-login mengembalikan 500 daripada menampilkan QR yang pasti
 * gagal ditukar 2 menit kemudian.
 *
 * @param {number} adminId
 * @param {string} serverUrl
 * @returns {Promise<string>} 64-character hex nonce
 */
export async function createNonce(adminId, serverUrl) {
  const nonce = crypto.randomBytes(32).toString('hex');
  const now = Date.now();

  await ensureTable();

  // Pembersihan oportunistik: hapus nonce kedaluwarsa lebih dari 1 hari.
  // Aman — baris seperti itu tidak mungkin lolos cek `expires_at > sekarang`.
  createCount += 1;
  if (createCount % CLEANUP_EVERY === 0) {
    try {
      await sequelize.query('DELETE FROM qr_nonces WHERE expires_at < ?', {
        replacements: [now - NONCE_RETENTION_MS],
      });
    } catch (error) {
      console.error('[qr-nonce] Pembersihan nonce lama gagal (diabaikan):', error?.message);
    }
  }

  try {
    await sequelize.query(
      'INSERT INTO qr_nonces (nonce_hash, admin_id, server_url, created_at, expires_at, used_at) ' +
      'VALUES (SHA2(?, 256), ?, ?, ?, ?, NULL)',
      { replacements: [nonce, adminId, serverUrl ?? null, now, now + NONCE_TTL_MS] }
    );
  } catch (error) {
    // FAIL-CLOSED (create): jangan kembalikan nonce yang tidak tersimpan.
    console.error('[qr-nonce] Gagal menyimpan nonce:', error?.message);
    throw error;
  }

  return nonce;
}

/**
 * Validate and consume a nonce (satu kali pakai).
 * Sekarang ASYNC — pemanggil wajib `await`.
 *
 * Satu-kali pakai dijamin atomik lewat UPDATE ... WHERE used_at IS NULL:
 * hanya pemanggil yang mendapat affectedRows === 1 yang dianggap valid,
 * jadi dua scan bersamaan tetap hanya satu yang berhasil.
 *
 * @param {string} nonce
 * @returns {Promise<{ valid: true, adminId: number, serverUrl: string }
 *                  | { valid: false, reason: string }>}
 */
export async function consumeNonce(nonce) {
  if (!nonce || typeof nonce !== 'string' || !/^[0-9a-f]{64}$/.test(nonce)) {
    return { valid: false, reason: 'Format nonce tidak valid.' };
  }

  try {
    await ensureTable();

    const now = Date.now();

    // Klaim atomik satu-kali (dihitung di MySQL: SHA2(nonce, 256) = nonce_hash).
    const [res, meta] = await sequelize.query(
      'UPDATE qr_nonces SET used_at = ? WHERE nonce_hash = SHA2(?, 256) AND used_at IS NULL AND expires_at > ?',
      { replacements: [now, nonce, now] }
    );
    const affectedRows = Number(res?.affectedRows ?? meta?.affectedRows ?? 0);

    if (affectedRows !== 1) {
      // Klaim gagal — cari alasan spesifik agar pesan tetap sama ramahnya
      // dengan versi in-memory sebelumnya (bentuk return tidak berubah).
      const rows = await sequelize.query(
        'SELECT used_at, expires_at FROM qr_nonces WHERE nonce_hash = SHA2(?, 256)',
        { replacements: [nonce], type: sequelize.QueryTypes.SELECT }
      );
      const row = rows?.[0];

      if (!row) {
        return { valid: false, reason: 'QR code tidak dikenal atau sudah kadaluarsa.' };
      }
      if (row.used_at !== null && row.used_at !== undefined) {
        return { valid: false, reason: 'QR code sudah pernah digunakan.' };
      }
      return { valid: false, reason: 'QR code kadaluarsa (berlaku 2 menit). Hasilkan QR code baru.' };
    }

    // Klaim sukses — ambil data admin/server yang terikat pada nonce ini.
    const rows = await sequelize.query(
      'SELECT admin_id, server_url FROM qr_nonces WHERE nonce_hash = SHA2(?, 256)',
      { replacements: [nonce], type: sequelize.QueryTypes.SELECT }
    );
    const row = rows?.[0];

    if (!row) {
      return { valid: false, reason: 'QR code tidak dikenal atau sudah kadaluarsa.' };
    }

    return { valid: true, adminId: Number(row.admin_id), serverUrl: row.server_url };
  } catch (error) {
    // FAIL-CLOSED (consume): nonce yang tidak bisa diverifikasi TIDAK BOLEH
    // lolos — tolak dengan pesan berikut (lihat catatan header file).
    console.error('[qr-nonce] DB error saat konsumsi nonce — fail-closed:', error?.message);
    return { valid: false, reason: 'Gagal memverifikasi QR code, coba lagi.' };
  }
}
