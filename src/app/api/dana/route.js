import { NextResponse } from 'next/server';
import { JurnalKas, PembayaranSPP, InfakSedekah, Pengeluaran, Backup } from '@/lib/models';
import sequelize from '@/lib/db';
import { Op } from 'sequelize';
import { requirePermission } from '@/lib/policy-guard';
import { reconcile } from '@/lib/reconcile';

// GET - Ringkasan dana
export async function GET(request) {
  try {
    // Gate izin modul ringkasan keuangan (aksi view)
    const denied = await requirePermission(request, 'keuangan_ringkasan', 'view');
    if (denied) return denied;


    const { searchParams } = new URL(request.url);
    const tahun = parseInt(searchParams.get('tahun')) || new Date().getFullYear();

    const startDate = new Date(tahun, 0, 1);
    const endDate = new Date(tahun, 11, 31, 23, 59, 59);

    // Total SPP tahun ini — hanya yang benar-benar masuk kas
    // (status lunas & metode bukan 'Belum Lunas')
    const totalSPP = await PembayaranSPP.sum('nominal', {
      where: {
        tahun_spp: tahun,
        status_bayar: 'lunas',
        metode_bayar: { [Op.ne]: 'Belum Lunas' },
      },
    }) || 0;

    // Piutang SPP tahun ini — nominal yang belum masuk kas
    const piutangSpp = await PembayaranSPP.sum('nominal', {
      where: {
        tahun_spp: tahun,
        [Op.or]: [{ status_bayar: 'belum_lunas' }, { metode_bayar: 'Belum Lunas' }],
      },
    }) || 0;

    // Total Infak tahun ini
    const totalInfak = await InfakSedekah.sum('nominal', {
      where: { tgl_terima: { [Op.between]: [startDate, endDate] } },
    }) || 0;

    // Total Pengeluaran tahun ini (dari tabel Pengeluaran, bukan JurnalKas)
    // Ini adalah data yang benar-benar diinput user
    const totalPengeluaran = await Pengeluaran.sum('nominal', {
      where: { tgl_keluar: { [Op.between]: [startDate, endDate] } },
    }) || 0;

    // Hitung jumlah pengeluaran dari tabel Pengeluaran
    const jumlahPengeluaran = await Pengeluaran.count({
      where: { tgl_keluar: { [Op.between]: [startDate, endDate] } },
    });

    // Total pemasukan tahun ini
    const totalPemasukanTahun = totalSPP + totalInfak;

    // Saldo terakhir (dari JurnalKas)
    const lastJurnal = await JurnalKas.findOne({
      order: [['id', 'DESC']],
    });
    const saldoAkhir = lastJurnal ? parseFloat(lastJurnal.saldo_berjalan) : 0;

    // Cek integritas ledger lewat reconcile() — BUKAN hardcode true.
    // is_consistent = invarian internal ledger (saldo terakhir = total masuk − keluar)
    const hasilReconcile = await reconcile();

    // Backup terakhir (kartu info di halaman Dana)
    const backupTerakhirRow = await Backup.findOne({ order: [['tgl_backup', 'DESC']] });
    const backupTerakhir = backupTerakhirRow ? backupTerakhirRow.tgl_backup : null;

    // Pengeluaran per kategori tahun ini
    const pengeluaranPerKategori = await Pengeluaran.findAll({
      where: { tgl_keluar: { [Op.between]: [startDate, endDate] } },
      attributes: [
        'kategori',
        [sequelize.fn('SUM', sequelize.col('nominal')), 'total'],
        [sequelize.fn('COUNT', sequelize.col('id')), 'jumlah'],
      ],
      group: ['kategori'],
      raw: true,
    });

    // Ringkasan bulanan tahun ini
    const ringkasanBulanan = [];
    for (let bulan = 1; bulan <= 12; bulan++) {
      const bulanStart = new Date(tahun, bulan - 1, 1);
      const bulanEnd = new Date(tahun, bulan, 0, 23, 59, 59);

      // Pengeluaran dari tabel Pengeluaran (data yang diinput user)
      const pengeluaranBulan = await Pengeluaran.sum('nominal', {
        where: { tgl_keluar: { [Op.between]: [bulanStart, bulanEnd] } },
      }) || 0;

      const sppBulan = await PembayaranSPP.sum('nominal', {
        where: {
          tahun_spp: tahun,
          bulan_spp: bulan,
        },
      }) || 0;

      const infakBulan = await InfakSedekah.sum('nominal', {
        where: { tgl_terima: { [Op.between]: [bulanStart, bulanEnd] } },
      }) || 0;

      ringkasanBulanan.push({
        bulan,
        spp: sppBulan,
        infak: infakBulan,
        pengeluaran: pengeluaranBulan,
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        tahun,
        saldo_akhir: saldoAkhir,
        is_consistent: hasilReconcile.konsisten,
        // Saldo hasil verifikasi ledger (dipakai pesan "Data Tidak Konsisten" di Dashboard)
        saldo_verifikasi: hasilReconcile.detail?.saldoJurnal ?? saldoAkhir,
        backup_terakhir: backupTerakhir,
        total_pemasukan_tahun: totalPemasukanTahun,
        total_spp_tahun: totalSPP,
        total_infak_tahun: totalInfak,
        total_pengeluaran_tahun: totalPengeluaran,
        jumlah_pengeluaran: jumlahPengeluaran,
        netto_tahun: totalPemasukanTahun - totalPengeluaran,
        piutang_spp: piutangSpp,
        pengeluaran_per_kategori: pengeluaranPerKategori,
        ringkasan_bulanan: ringkasanBulanan,
      },
    });
  } catch (error) {
    console.error('Get dana error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
