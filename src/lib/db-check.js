const fs = require('fs');
const path = require('path');
const dotenvPath = path.resolve(__dirname, '../../.env.local');
const dotenvFallback = path.resolve(__dirname, '../../.env');
require('dotenv').config({ path: fs.existsSync(dotenvPath) ? dotenvPath : dotenvFallback });

const { QueryTypes } = require('sequelize');
const {
  sequelize,
  PembayaranSPP,
  PembayaranLain,
  InfakSedekah,
  Pengeluaran,
  Absensi,
  BukuPrestasiSantri,
  Santri,
} = require('./models');

function rupiah(value) {
  return new Intl.NumberFormat('id-ID').format(Number(value || 0));
}

async function run() {
  const critical = [];
  const warnings = [];

  try {
    console.log('🔎 Memeriksa integritas database...');
    await sequelize.authenticate();
    console.log('✅ Koneksi database OK');

    const duplicateSpp = await sequelize.query(
      `
      SELECT santri_id, tahun_spp, bulan_spp, COUNT(*) AS total
      FROM pembayaran_spp
      GROUP BY santri_id, tahun_spp, bulan_spp
      HAVING COUNT(*) > 1
      ORDER BY total DESC
      LIMIT 20
      `,
      { type: QueryTypes.SELECT }
    );
    if (duplicateSpp.length > 0) {
      critical.push(`Duplikasi pembayaran SPP terdeteksi (${duplicateSpp.length} grup)`);
    }

    const orphanSpp = await sequelize.query(
      `
      SELECT p.id
      FROM pembayaran_spp p
      LEFT JOIN santri s ON s.id = p.santri_id
      LEFT JOIN admins a ON a.id = p.admin_id
      WHERE s.id IS NULL OR a.id IS NULL
      LIMIT 20
      `,
      { type: QueryTypes.SELECT }
    );
    if (orphanSpp.length > 0) {
      critical.push(`Data pembayaran_spp yatim/orphan terdeteksi (${orphanSpp.length} baris sampel)`);
    }

    const orphanPembayaranLain = await sequelize.query(
      `
      SELECT p.id
      FROM pembayaran_lain p
      LEFT JOIN santri s ON s.id = p.santri_id
      LEFT JOIN admins a ON a.id = p.admin_id
      LEFT JOIN kegiatan k ON k.id = p.kegiatan_id
      WHERE s.id IS NULL OR a.id IS NULL OR k.id IS NULL
      LIMIT 20
      `,
      { type: QueryTypes.SELECT }
    );
    if (orphanPembayaranLain.length > 0) {
      critical.push(`Data pembayaran_lain yatim/orphan terdeteksi (${orphanPembayaranLain.length} baris sampel)`);
    }

    const orphanAbsensi = await sequelize.query(
      `
      SELECT a.id
      FROM absensi a
      LEFT JOIN santri s ON s.id = a.santri_id
      LEFT JOIN admins ad ON ad.id = a.admin_id
      WHERE s.id IS NULL OR ad.id IS NULL
      LIMIT 20
      `,
      { type: QueryTypes.SELECT }
    );
    if (orphanAbsensi.length > 0) {
      critical.push(`Data absensi yatim/orphan terdeteksi (${orphanAbsensi.length} baris sampel)`);
    }

    const orphanPrestasi = await sequelize.query(
      `
      SELECT p.id
      FROM buku_prestasi_santri p
      LEFT JOIN santri s ON s.id = p.santri_id
      LEFT JOIN admins ad ON ad.id = p.admin_id
      WHERE s.id IS NULL OR ad.id IS NULL
      LIMIT 20
      `,
      { type: QueryTypes.SELECT }
    );
    if (orphanPrestasi.length > 0) {
      critical.push(`Data buku_prestasi_santri yatim/orphan terdeteksi (${orphanPrestasi.length} baris sampel)`);
    }

    const nominalInvalid = {
      spp: await PembayaranSPP.count({ where: sequelize.where(sequelize.col('nominal'), '<=', 0) }),
      lain: await PembayaranLain.count({ where: sequelize.where(sequelize.col('nominal'), '<=', 0) }),
      infak: await InfakSedekah.count({ where: sequelize.where(sequelize.col('nominal'), '<=', 0) }),
      pengeluaran: await Pengeluaran.count({ where: sequelize.where(sequelize.col('nominal'), '<=', 0) }),
    };

    const totalInvalidNominal = Object.values(nominalInvalid).reduce((sum, v) => sum + Number(v || 0), 0);
    if (totalInvalidNominal > 0) {
      critical.push(`Nominal <= 0 terdeteksi pada transaksi (${totalInvalidNominal} baris)`);
    }

    const invalidNikCount = await Santri.count({
      where: sequelize.where(sequelize.col('nik'), 'NOT REGEXP', '^[0-9]{16}$'),
    });
    if (invalidNikCount > 0) {
      warnings.push(`Format NIK tidak valid terdeteksi pada data santri (${invalidNikCount} baris)`);
    }

    const invalidNoAbsenCount = await Santri.count({
      where: sequelize.where(sequelize.col('no_absen'), '<=', 0),
    });
    if (invalidNoAbsenCount > 0) {
      warnings.push(`No. absen <= 0 terdeteksi pada data santri (${invalidNoAbsenCount} baris)`);
    }

    // Invarian internal ledger (saldo baris terakhir = total masuk − keluar).
    // Perhitungan & SEMANTIK TUNGGAL diimpor dari reconcile.js (modul ESM,
    // dimuat via dynamic import dari skrip CJS ini) supaya CLI dan runtime
    // tidak pernah berbeda pendapat. (Dulu: db-check memakai toleransi
    // selisih Rp 1 dengan Math.abs, reconcile memakai pembulatan 2 desimal
    // eksak — dua semantik berbeda untuk invarian yang sama. Sekarang
    // keduanya: bulatkan 2 desimal, bandingkan eksak === 0.)
    const { hitungInvarianInternal } = await import('./reconcile.js');
    const invarian = await hitungInvarianInternal();
    const {
      totalMasukJurnal: totalMasuk,
      totalKeluarJurnal: totalKeluar,
      saldoJurnal: saldoTercatat,
      selisihInternal: selisihSaldo,
    } = invarian;
    const saldoVerifikasi = totalMasuk - totalKeluar;

    if (!invarian.konsisten) {
      critical.push(`Saldo jurnal tidak konsisten (selisih Rp ${rupiah(selisihSaldo)})`);
    }

    if (!invarian.adaBarisJurnal) {
      warnings.push('Tabel jurnal_kas belum memiliki data transaksi');
    }

    console.log('');
    console.log('📊 Ringkasan:');
    console.log(`- Total masuk jurnal : Rp ${rupiah(totalMasuk)}`);
    console.log(`- Total keluar jurnal: Rp ${rupiah(totalKeluar)}`);
    console.log(`- Saldo verifikasi   : Rp ${rupiah(saldoVerifikasi)}`);
    console.log(`- Saldo tercatat     : Rp ${rupiah(saldoTercatat)}`);

    if (warnings.length > 0) {
      console.log('');
      console.log('⚠️ Warning:');
      warnings.forEach((item) => console.log(`- ${item}`));
    }

    if (critical.length > 0) {
      console.log('');
      console.log('❌ Temuan kritis:');
      critical.forEach((item) => console.log(`- ${item}`));
      process.exit(1);
    }

    console.log('');
    console.log('✅ Integritas database baik');
    process.exit(0);
  } catch (error) {
    console.error('❌ Gagal cek database:', error.message);
    process.exit(1);
  }
}

run();
