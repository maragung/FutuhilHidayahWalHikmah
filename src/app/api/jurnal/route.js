import { NextResponse } from 'next/server';
import { JurnalKas, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { Op } from 'sequelize';
import { requirePermission } from '@/lib/policy-guard';
// GET - Ambil jurnal kas
export async function GET(request) {
  try {

    // Gate izin modul jurnal (aksi view).
    // ROLE_DEFAULTS: Developer & Pimpinan TPQ is_super, Bendahara jurnal view.
    const denied = await requirePermission(request, 'jurnal', 'view');
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const tahun = searchParams.get('tahun');
    const bulan = searchParams.get('bulan');
    const jenis = searchParams.get('jenis');
    const page = parseInt(searchParams.get('page')) || 1;
    const limit = parseInt(searchParams.get('limit')) || 100;
    const offset = (page - 1) * limit;

    const where = {};

    // Filter periode memakai tanggal ekonomi transaksi (tgl_transaksi),
    // konsisten dengan sort di bawah & dengan laporan export
    if (tahun && bulan) {
      const startDate = new Date(tahun, bulan - 1, 1);
      const endDate = new Date(tahun, bulan, 0, 23, 59, 59);
      where.tgl_transaksi = { [Op.between]: [startDate, endDate] };
    } else if (tahun) {
      const startDate = new Date(tahun, 0, 1);
      const endDate = new Date(tahun, 11, 31, 23, 59, 59);
      where.tgl_transaksi = { [Op.between]: [startDate, endDate] };
    }

    if (jenis) {
      where.jenis = jenis;
    }

    // Saldo awal periode & peta saldo ekonomi hanya dihitung saat filter
    // tahun aktif; tanpa tahun, perilaku lama dipertahankan.
    let saldoAwal = null;
    let saldoMap = null;

    if (tahun) {
      const periodStart = new Date(Number(tahun), bulan ? Number(bulan) - 1 : 0, 1);

      // Saldo awal periode = total masuk - total keluar sebelum periode
      const masukSum = await JurnalKas.sum('nominal', {
        where: { jenis: 'Masuk', tgl_transaksi: { [Op.lt]: periodStart } },
      }) || 0;
      const keluarSum = await JurnalKas.sum('nominal', {
        where: { jenis: 'Keluar', tgl_transaksi: { [Op.lt]: periodStart } },
      }) || 0;
      saldoAwal = Number(masukSum) - Number(keluarSum);

      // Peta saldo ekonomi: running balance diurutkan per tanggal transaksi
      // (bukan per urutan input) — menjangkau seluruh periode tanpa jenis/limit.
      const periodeRows = await JurnalKas.findAll({
        where: { tgl_transaksi: where.tgl_transaksi },
        attributes: ['id', 'tgl_transaksi', 'jenis', 'nominal'],
        order: [['tgl_transaksi', 'ASC'], ['id', 'ASC']],
      });
      saldoMap = {};
      let running = saldoAwal;
      periodeRows.forEach((row) => {
        running += row.jenis === 'Masuk' ? Number(row.nominal) : -Number(row.nominal);
        saldoMap[row.id] = running;
      });
    }

    // Deteksi backdate: hari kalender tanggal_aksi setelah hari kalender
    // tgl_transaksi (jam diabaikan, dibandingkan per tahun/bulan/tanggal).
    const isBackdateEntry = (tanggalAksi, tanggalTransaksi) => {
      if (!tanggalAksi || !tanggalTransaksi) return false;
      const aksi = new Date(tanggalAksi);
      const transaksi = new Date(tanggalTransaksi);
      if (Number.isNaN(aksi.getTime()) || Number.isNaN(transaksi.getTime())) return false;
      const kunciHari = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
      return kunciHari(aksi) > kunciHari(transaksi);
    };

    const { count, rows } = await JurnalKas.findAndCountAll({
      where,
      include: [
        { model: Admin, as: 'admin', attributes: ['nama_lengkap'] },
      ],
      order: [['tgl_transaksi', 'DESC'], ['id', 'DESC']],
      limit,
      offset,
    });

    const normalizedRows = rows.map((row) => {
      const data = row.toJSON();
      const keterangan = String(data.keterangan || '');
      const referensi = String(data.referensi_kode || '');
      const isKoreksiSPP =
        data.jenis === 'Keluar' &&
        (keterangan.startsWith('Pembatalan pembayaran SPP') ||
          (referensi.startsWith('REV-') && keterangan.includes('pembayaran SPP')));

      return {
        ...data,
        tanggal_aksi: data.tanggal_aksi || data.tgl_transaksi,
        tanggal: data.tanggal_aksi || data.tgl_transaksi,
        is_koreksi_spp: isKoreksiSPP,
        saldo_ekonomi: saldoMap ? (saldoMap[data.id] ?? null) : null,
        is_backdate: isBackdateEntry(data.tanggal_aksi, data.tgl_transaksi),
      };
    });

    return NextResponse.json({
      success: true,
      data: normalizedRows,
      saldo_awal_periode: saldoAwal,
      pagination: {
        total: count,
        halaman: page,
        limit,
        totalHalaman: Math.ceil(count / limit),
      },
    });
  } catch (error) {
    console.error('Get jurnal error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
