// ============================================================
// Rekonsiliasi integritas kas (read-only, tanpa transaksi).
//
// Membandingkan dua sisi:
//  1. Invarian INTERNAL ledger: saldo pada baris jurnal terakhir
//     harus sama dengan SUM(Masuk) − SUM(Keluar) seluruh jurnal.
//  2. Selisih SUMBER: kas menurut ledger vs kas menurut tabel
//     transaksi (saldo awal pembukuan + SPP lunas + infak +
//     pembayaran-lain kegiatan gabung − pengeluaran).
//
// KETERBATASAN TERDOKUMENTASI:
//  - Bila `tahun` diberikan, kasJurnal dihitung sebagai MUTASI BERSIH
//    jurnal pada tahun tersebut (SUM masuk − keluar dengan
//    tgl_transaksi dalam tahun itu) dan TIDAK memperhitungkan saldo
//    awal tahun sebelumnya; sumber kas (SPP/infak/pengeluaran/
//    pembayaran-lain/saldo awal) difilter per tahun sesuai kolom
//    periodenya (SPP pakai tahun_spp, saldo awal & lainnya tanggal
//    transaksinya sendiri — saldo awal dihitung dari tanggal ekonomi
//    entri jurnalnya, sehingga saldo awal tahun lampau hanya masuk ke
//    perhitungan tahun tanggal ekonominya).
//  - Baris jurnal lama yang gagal ditautkan ke sumber oleh backfill
//    tetap dihitung pada sisi ledger.
// ============================================================
import { Op } from 'sequelize';
// Modul ini juga dimuat oleh skrip CLI CJS (db-check.js) via dynamic import
// pada Node murni. Resolver ESM Node murni tidak mendukung impor direktori
// ('./models') dan named export CJS tidak selalu terdeteksi cjs-module-lexer,
// jadi dipakai default import + destructure (kompatibel juga di Next.js).
import models from './models/index.js';
const { JurnalKas, PembayaranSPP, InfakSedekah, Pengeluaran, PembayaranLain, Kegiatan } = models;

// Pembulatan ke 2 desimal agar selisih float tidak memunculkan noise
function round2(nilai) {
  return Math.round((Number(nilai) || 0) * 100) / 100;
}

/**
 * Invarian INTERNAL ledger — SATU-SATUNYA definisi perhitungan ini, dipakai
 * runtime (reconcile() → dana/route.js & cron db-check) maupun skrip CLI
 * (db-check.js). Jangan mendefinisikan ulang di tempat lain.
 *
 * SEMANTIK TUNGGAL (jangan diubah sepihak): saldo pada baris jurnal TERAKHIR
 * harus sama dengan total masuk − total keluar SELURUH jurnal. Selisihnya
 * dibulatkan ke 2 desimal lalu dibandingkan SECARA EKSAK —
 * konsisten ⇔ selisihInternal === 0. (Versi lama db-check.js memakai
 * toleransi selisih Rp 1; toleransi itu sudah DIBUANG demi satu semantik.)
 *
 * @returns {Promise<{adaBarisJurnal:boolean, saldoJurnal:number, totalMasukJurnal:number, totalKeluarJurnal:number, selisihInternal:number, konsisten:boolean}>}
 */
export async function hitungInvarianInternal() {
  const lastJurnal = await JurnalKas.findOne({ order: [['id', 'DESC']] });
  const saldoJurnal = lastJurnal ? Number(lastJurnal.saldo_berjalan) : 0;

  const totalMasukJurnal = Number(
    (await JurnalKas.sum('nominal', { where: { jenis: 'Masuk' } })) || 0
  );
  const totalKeluarJurnal = Number(
    (await JurnalKas.sum('nominal', { where: { jenis: 'Keluar' } })) || 0
  );

  // Invarian internal: saldo baris terakhir = total masuk − total keluar
  const selisihInternal = round2(saldoJurnal - (totalMasukJurnal - totalKeluarJurnal));

  return {
    adaBarisJurnal: Boolean(lastJurnal),
    saldoJurnal,
    totalMasukJurnal,
    totalKeluarJurnal,
    selisihInternal,
    konsisten: selisihInternal === 0,
  };
}

/**
 * Hitung rekonsiliasi kas.
 *
 * @param {number|null} tahun - bila diisi, filter sumber kas per tahun;
 *        bila null/undefined → perbandingan all-time.
 * @returns {Promise<{konsisten:boolean, selisihInternal:number, selisihSumber:number, detail:object}>}
 */
export async function reconcile(tahun = null) {
  // ── Sisi ledger (all-time) — via hitungInvarianInternal() ──
  const {
    saldoJurnal,
    totalMasukJurnal,
    totalKeluarJurnal,
    selisihInternal,
  } = await hitungInvarianInternal();

  // ── Sisi sumber kas ───────────────────────────────────────
  // Tentukan periode tahun (atau null = all-time)
  const tahunNum = tahun !== null && tahun !== undefined && String(tahun).trim() !== ''
    ? Number(tahun)
    : null;
  const pakaiTahun = Number.isInteger(tahunNum) && tahunNum >= 1000 && tahunNum <= 9999;
  const periode = pakaiTahun
    ? { start: new Date(tahunNum, 0, 1), end: new Date(tahunNum, 11, 31, 23, 59, 59, 999) }
    : null;

  // SPP: hanya yang benar-benar masuk kas (lunas & metode nyata).
  // Filter tahun SPP memakai kolom tahun_spp (periode SPP), bukan tgl_bayar.
  const sppWhere = {
    status_bayar: 'lunas',
    metode_bayar: { [Op.ne]: 'Belum Lunas' },
    ...(pakaiTahun ? { tahun_spp: tahunNum } : {}),
  };
  const sppLunas = Number((await PembayaranSPP.sum('nominal', { where: sppWhere })) || 0);

  // Infak/sedekah: difilter tanggal terima
  const infak = Number(
    (await InfakSedekah.sum('nominal', {
      where: periode ? { tgl_terima: { [Op.between]: [periode.start, periode.end] } } : {},
    })) || 0
  );

  // Pengeluaran: difilter tanggal keluar
  const pengeluaran = Number(
    (await Pengeluaran.sum('nominal', {
      where: periode ? { tgl_keluar: { [Op.between]: [periode.start, periode.end] } } : {},
    })) || 0
  );

  // Pembayaran lain: hanya kegiatan yang digabung ke saldo utama
  const plRows = await PembayaranLain.findAll({
    attributes: ['nominal'],
    ...(periode ? { where: { tgl_bayar: { [Op.between]: [periode.start, periode.end] } } } : {}),
    include: [
      { model: Kegiatan, as: 'kegiatan', attributes: [], where: { gabung_saldo_utama: true } },
    ],
    raw: true,
  });
  const pembayaranLain = plRows.reduce((total, row) => total + Number(row.nominal || 0), 0);

  // Saldo awal pembukuan (opening balance): entri jurnal dengan sumber
  // virtual 'saldo_awal' (SALDO_AWAL_SOURCE_TABLE di src/lib/ledger.js —
  // konstanta string sengaja ditulis lokal agar file ini tetap bisa
  // dimuat skrip CLI CJS di Node murni, lihat catatan impor di atas).
  // WAJIB masuk sisi sumber kas, kalau tidak cron db-check akan
  // melaporkan selisihSumber palsu sebesar saldo awal.
  const saldoAwalNet = round2(
    Number(
      (await JurnalKas.sum('nominal', {
        where: {
          source_table: 'saldo_awal',
          jenis: 'Masuk',
          ...(periode ? { tgl_transaksi: { [Op.between]: [periode.start, periode.end] } } : {}),
        },
      })) || 0
    ) -
      Number(
        (await JurnalKas.sum('nominal', {
          where: {
            source_table: 'saldo_awal',
            jenis: 'Keluar',
            ...(periode ? { tgl_transaksi: { [Op.between]: [periode.start, periode.end] } } : {}),
          },
        })) || 0
      )
  );

  const sumberKas = saldoAwalNet + sppLunas + infak + pembayaranLain - pengeluaran;

  // ── Kas jurnal pembanding untuk selisihSumber ─────────────
  // All-time: saldo baris terakhir.
  // Per tahun: mutasi bersih jurnal tahun itu (tanpa saldo awal — lihat
  // keterbatasan terdokumentasi di atas).
  let kasJurnal = saldoJurnal;
  if (periode) {
    const masukTahun = Number(
      (await JurnalKas.sum('nominal', {
        where: { jenis: 'Masuk', tgl_transaksi: { [Op.between]: [periode.start, periode.end] } },
      })) || 0
    );
    const keluarTahun = Number(
      (await JurnalKas.sum('nominal', {
        where: { jenis: 'Keluar', tgl_transaksi: { [Op.between]: [periode.start, periode.end] } },
      })) || 0
    );
    kasJurnal = round2(masukTahun - keluarTahun);
  }

  return {
    konsisten: selisihInternal === 0,
    selisihInternal,
    selisihSumber: round2(kasJurnal - sumberKas),
    detail: {
      saldoJurnal,
      totalMasukJurnal,
      totalKeluarJurnal,
      kasJurnal,
      saldoAwalNet,
      sppLunas,
      infak,
      pembayaranLain,
      pengeluaran,
    },
  };
}
