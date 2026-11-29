import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { BukuPrestasiSantri, Santri, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { requirePermission } from '@/lib/policy-guard';

const JENIS_PRESTASI_OPTIONS = ['surat_doa', 'halaman'];

// Verifikasi PIN pelaku (pola sama dengan modul infak/pengeluaran)
async function verifyPin(adminId, pin) {
  const admin = await Admin.findByPk(adminId);
  if (!admin) return { ok: false, status: 404, pesan: 'Admin tidak ditemukan' };
  if (!pin) return { ok: false, status: 400, pesan: 'PIN wajib diisi' };
  const valid = await admin.validPin(pin);
  if (!valid) return { ok: false, status: 403, pesan: 'PIN tidak valid' };
  return { ok: true };
}

// PUT - Update catatan prestasi (izin modul Buku Prestasi, aksi write)
export async function PUT(request, { params }) {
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

    // Wajib verifikasi PIN pelaku untuk perubahan data
    const body = await request.json();
    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) {
      return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });
    }

    const { id } = await params;
    const prestasi = await BukuPrestasiSantri.findByPk(id);
    if (!prestasi) {
      return NextResponse.json({ success: false, pesan: 'Catatan prestasi tidak ditemukan' }, { status: 404 });
    }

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

    const dataSebelum = prestasi.toJSON();
    await prestasi.update({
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

    await createBackup('Update Buku Prestasi Santri', 'buku_prestasi_santri', dataSebelum, prestasi.toJSON(), auth.user.id);

    return NextResponse.json({ success: true, pesan: 'Catatan prestasi berhasil diperbarui', data: prestasi });
  } catch (error) {
    console.error('Update prestasi santri error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// DELETE - Hapus catatan prestasi (izin modul Buku Prestasi, aksi delete)
export async function DELETE(request, { params }) {
  try {
    // Gate izin modul prestasi (aksi delete)
    const denied = await requirePermission(request, 'prestasi', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) {
      return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    }

    // Wajib verifikasi PIN pelaku untuk penghapusan
    let body = {};
    try { body = await request.json(); } catch { /* tanpa body */ }
    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) {
      return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });
    }

    const { id } = await params;
    const prestasi = await BukuPrestasiSantri.findByPk(id);
    if (!prestasi) {
      return NextResponse.json({ success: false, pesan: 'Catatan prestasi tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = prestasi.toJSON();
    await prestasi.destroy();
    await createBackup('Hapus Buku Prestasi Santri', 'buku_prestasi_santri', dataSebelum, null, auth.user.id);

    return NextResponse.json({ success: true, pesan: 'Catatan prestasi berhasil dihapus' });
  } catch (error) {
    console.error('Delete prestasi santri error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}