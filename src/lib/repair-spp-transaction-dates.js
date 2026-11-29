// ============================================================
// ALAT PERBAIKAN LEGACY SEKALI JALAN (one-off) — HANYA VIA SKRIP NPM:
//   npm run db:repair:spp-dates
//
// Alat ini memperbaiki data PRA-LEDGER (sebelum modul src/lib/ledger.js
// ada): menyelaraskan tgl_bayar pembayaran SPP dan tgl_transaksi jurnal
// terkait ke periode SPP (tahun_spp/bulan_spp). Ini BUKAN mekanisme
// paralel runtime — semua penulisan jurnal saat runtime WAJIB melalui
// modul ledger (postJournal/adjustSource/reverseAllForSource).
//
// Mengapa masih ada JurnalKas.update langsung di sini: baris jurnal yang
// dibidik adalah data legacy yang ditautkan lewat referensi_kode lama
// ('SPP-…'/'ADJ-…'/'REV-…'), bukan lewat tautan sumber ledger
// (source_table/source_id), sehingga tidak bisa dibidik helper ledger.
// Alat ini satu-satunya pengecualian yang boleh menyentuh baris legacy
// secara langsung; ia hanya menggeser TANGGAL (periode pelaporan) dan
// tidak pernah mengubah nominal/saldo. Alat ini tidak pernah dijalankan
// otomatis oleh aplikasi (skrip npm manual saja).
// ============================================================
const fs = require('fs');
const path = require('path');
const dotenvPath = path.resolve(__dirname, '../../.env.local');
const dotenvFallback = path.resolve(__dirname, '../../.env');
require('dotenv').config({ path: fs.existsSync(dotenvPath) ? dotenvPath : dotenvFallback });

// utils.js adalah modul ESM bergaya bundler Next.js — dari skrip CJS ini
// dimuat lewat dynamic import (satu-satunya cara CJS → ESM). Resolver ESM
// Node murni tidak mengenali impor relatif tanpa ekstensi ('./models/Backup')
// yang dipakai di dalam utils.js, jadi dipasang hook resolusi minimal:
// bila resolusi normal gagal (ERR_MODULE_NOT_FOUND), coba lagi dengan
// akhiran '.js'. Hook ini hanya berlaku untuk proses skrip ini.
const { register } = require('node:module');
const { pathToFileURL } = require('node:url');

const HOOK_RESOLVE_LEGACY = `
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (err && err.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) {
      return nextResolve(specifier + '.js', context);
    }
    throw err;
  }
}
`;
register(
  'data:text/javascript,' + encodeURIComponent(HOOK_RESOLVE_LEGACY),
  pathToFileURL(__filename)
);

const { Op } = require('sequelize');
const { sequelize, PembayaranSPP, JurnalKas } = require('./models');

async function main() {
  let transaction;

  try {
    console.log('Menyelaraskan tanggal pembayaran SPP dan jurnal ke periode SPP...');

    // Aturan tanggal SPP diambil dari SATU sumber kebenaran: utils.js
    // (modul ESM, sama persis dengan yang dipakai route pembayaran).
    // Salinan pribadi di skrip ini sudah dihapus supaya tidak pernah
    // berbeda perilaku dengan aplikasi.
    const { resolveSppTransactionDate } = await import('./utils.js');

    await sequelize.authenticate();
    transaction = await sequelize.transaction();

    const pembayaranList = await PembayaranSPP.findAll({
      attributes: ['id', 'kode_invoice', 'tgl_bayar', 'bulan_spp', 'tahun_spp'],
      order: [['id', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    let pembayaranUpdated = 0;
    let jurnalUpdated = 0;

    for (const pembayaran of pembayaranList) {
      const targetDate = resolveSppTransactionDate(pembayaran.tahun_spp, pembayaran.bulan_spp, pembayaran.tgl_bayar);
      const currentDate = new Date(pembayaran.tgl_bayar);

      const isPembayaranMismatch =
        currentDate.getFullYear() !== targetDate.getFullYear() ||
        currentDate.getMonth() !== targetDate.getMonth() ||
        currentDate.getDate() !== targetDate.getDate();

      if (isPembayaranMismatch) {
        await pembayaran.update({ tgl_bayar: targetDate }, { transaction });
        pembayaranUpdated += 1;
      }

      // Pengecualian terdokumentasi (lihat header file): update TANGGAL
      // langsung pada jurnal legacy yang ditautkan lewat referensi_kode
      // lama (kode invoice / 'ADJ-<kode>' / 'REV-<kode>'), bukan lewat
      // tautan sumber ledger. Hanya periode yang digeser — nominal dan
      // saldo_berjalan tidak disentuh sama sekali.
      const [affectedRows] = await JurnalKas.update(
        { tgl_transaksi: targetDate },
        {
          where: {
            referensi_kode: {
              [Op.in]: [
                pembayaran.kode_invoice,
                `ADJ-${pembayaran.kode_invoice}`,
                `REV-${pembayaran.kode_invoice}`,
              ],
            },
          },
          transaction,
        }
      );

      jurnalUpdated += Number(affectedRows || 0);
    }

    await transaction.commit();
    console.log(`Selesai. Pembayaran diperbarui: ${pembayaranUpdated}. Jurnal diperbarui: ${jurnalUpdated}.`);
    process.exit(0);
  } catch (error) {
    if (transaction) {
      await transaction.rollback();
    }
    console.error('Gagal memperbaiki tanggal transaksi SPP:', error);
    process.exit(1);
  }
}

main();
