import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Admin, Santri, PembayaranSPP, InfakSedekah, Pengeluaran, JurnalKas, Backup, Saran, Pengaturan, Kegiatan, PembayaranLain } from '@/lib/models';
import sequelize from '@/lib/db';
import crypto from 'crypto';
import { requirePermission } from '@/lib/policy-guard';

async function fetchAllData() {
  // raw: true melewati toJSON model — password & pin WAJIB di-exclude
  // agar hash tidak ikut terekspor (JSON polos maupun terenkripsi).
  const [
    admins, santri, pembayaran_spp, infak_sedekah,
    pengeluaran, jurnal_kas, backup_log, saran,
    pengaturan, kegiatan, pembayaran_lain,
  ] = await Promise.all([
    Admin.findAll({ attributes: { exclude: ['password', 'pin'] }, raw: true }),
    Santri.findAll({ raw: true }),
    PembayaranSPP.findAll({ raw: true }),
    InfakSedekah.findAll({ raw: true }),
    Pengeluaran.findAll({ raw: true }),
    JurnalKas.findAll({ raw: true }),
    Backup.findAll({ raw: true }),
    Saran.findAll({ raw: true }),
    Pengaturan.findAll({ raw: true }),
    Kegiatan.findAll({ raw: true }),
    PembayaranLain.findAll({ raw: true }),
  ]);

  return {
    admins, santri, pembayaran_spp, infak_sedekah,
    pengeluaran, jurnal_kas, backup_log, saran,
    pengaturan, kegiatan, pembayaran_lain,
  };
}

// GET - Export database plain JSON (backward compatibility)
// Izin modul Export Data (aksi view)
export async function GET(request) {
  try {
    // Gate izin modul export_data (aksi view)
    const denied = await requirePermission(request, 'export_data', 'view');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const data = await fetchAllData();

    return NextResponse.json({
      success: true,
      exported_at: new Date().toISOString(),
      exported_by: auth.user.nama_lengkap,
      data,
    });
  } catch (error) {
    console.error('Export database error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// POST - Export database terenkripsi dengan password
// Izin modul Export Data (aksi view)
export async function POST(request) {
  try {
    // Gate izin modul export_data (aksi view)
    const denied = await requirePermission(request, 'export_data', 'view');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const body = await request.json();
    const { password } = body;

    if (!password || password.length < 8) {
      return NextResponse.json({ success: false, pesan: 'Password enkripsi minimal 8 karakter' }, { status: 400 });
    }

    const data = await fetchAllData();
    const payload = JSON.stringify({
      success: true,
      exported_at: new Date().toISOString(),
      exported_by: auth.user.nama_lengkap,
      data,
    }, null, 2);

    // Enkripsi dengan AES-256-CBC — key diturunkan via scrypt dengan salt
    // acak per-file (bukan sha256(password) langsung)
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(16);
    const key = crypto.scryptSync(String(password), salt, 32);
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);

    // Format: 4-byte magic + 1-byte versi (2 = scrypt+salt) + 16-byte salt + 16-byte IV + encrypted data
    const magic = Buffer.from('TPQD'); // TPQ Database marker
    const version = Buffer.from([2]);
    const result = Buffer.concat([magic, version, salt, iv, encrypted]);

    return new Response(result, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="backup-tpq-${new Date().toISOString().split('T')[0]}.tpqdb"`,
        'Content-Length': result.length.toString(),
      },
    });
  } catch (error) {
    console.error('Export database encrypted error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
