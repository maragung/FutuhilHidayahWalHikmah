import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { BukuPrestasiSantri, Santri, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { Op } from 'sequelize';
import { createBackup } from '@/lib/utils';
import { requirePermission } from '@/lib/policy-guard';

const JENIS_PRESTASI_OPTIONS = ['surat_doa', 'halaman'];

// GET - Ambil catatan prestasi (izin modul Buku Prestasi, aksi view)
export async function GET(request) {
  try {
    // Gate izin modul prestasi (aksi view)
    const denied = await requirePermission(request, 'prestasi', 'view');
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const jenisPrestasi = searchParams.get('jenis_prestasi') || '';
    const santriId = searchParams.get('santri_id') || '';
    const tahun = parseInt(searchParams.get('tahun') || `${new Date().getFullYear()}`, 10);
    const bulan = searchParams.get('bulan') || '';

    const where = {};
    if (jenisPrestasi && JENIS_PRESTASI_OPTIONS.includes(jenisPrestasi)) {
      where.jenis_prestasi = jenisPrestasi;
    }
    if (santriId) {
      where.santri_id = parseInt(santriId, 10);
    }

    const startDate = bulan
      ? `${tahun}-${String(parseInt(bulan, 10)).padStart(2, '0')}-01`
      : `${tahun}-01-01`;
    const endDate = bulan
      ? `${tahun}-${String(parseInt(bulan, 10)).padStart(2, '0')}-31`
      : `${tahun}-12-31`;
    where.tanggal = { [Op.between]: [startDate, endDate] };

    const rows = await BukuPrestasiSantri.findAll({
      where,
      include: [
        { model: Santri, as: 'santri', attributes: ['id', 'no_absen', 'nama_lengkap', 'jilid'] },
        { model: Admin, as: 'admin', attributes: ['id', 'nama_lengkap', 'jabatan'] },
      ],
      order: [['tanggal', 'DESC'], ['santri_id', 'ASC'], ['id', 'DESC']],
    });

    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    console.error('Get prestasi santri error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// POST - Tambah catatan prestasi (izin modul Buku Prestasi, aksi write)
export async function POST(request) {
  try {
    // Gate izin modul prestasi (aksi write)
    const denied = await requirePermission(request, 'prestasi', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) {
      return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    }

    const body = await request.json();
    const { santri_id, tanggal, jilid, paraf, keterangan } = body;
    const judulPrestasi = String(body.judul_prestasi || '').trim() || null;
    const halamanPrestasi = String(body.halaman || '').trim() || null;
    const jenisPrestasi = judulPrestasi ? 'surat_doa' : 'halaman';

    if (!santri_id || !tanggal) {
      return NextResponse.json({ success: false, pesan: 'Santri dan tanggal wajib diisi' }, { status: 400 });
    }
    if (!judulPrestasi && !halamanPrestasi) {
      return NextResponse.json({ success: false, pesan: 'Isi minimal Surat Pendek / Doa Harian atau Halaman Buku Prestasi Jilid' }, { status: 400 });
    }
    if (!JENIS_PRESTASI_OPTIONS.includes(jenisPrestasi)) {
      return NextResponse.json({ success: false, pesan: 'Jenis prestasi tidak valid' }, { status: 400 });
    }

    const santri = await Santri.findByPk(santri_id);
    if (!santri) {
      return NextResponse.json({ success: false, pesan: 'Santri tidak ditemukan' }, { status: 404 });
    }

    const prestasi = await BukuPrestasiSantri.create({
      santri_id: santri.id,
      admin_id: admin.id,
      tanggal,
      jenis_prestasi: jenisPrestasi,
      judul_prestasi: judulPrestasi,
      jilid: String(jilid || santri.jilid || '').trim() || santri.jilid,
      halaman: halamanPrestasi,
      ust_nama: admin.nama_lengkap,
      paraf: String(paraf || '').trim() || admin.nama_lengkap,
      keterangan: String(keterangan || '').trim() || null,
    });

    await createBackup('Tambah Buku Prestasi Santri', 'buku_prestasi_santri', null, prestasi.toJSON(), auth.user.id);

    return NextResponse.json({ success: true, pesan: 'Catatan prestasi berhasil ditambahkan', data: prestasi }, { status: 201 });
  } catch (error) {
    console.error('Create prestasi santri error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}