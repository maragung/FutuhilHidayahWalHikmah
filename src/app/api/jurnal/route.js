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
      };
    });

    return NextResponse.json({
      success: true,
      data: normalizedRows,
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
