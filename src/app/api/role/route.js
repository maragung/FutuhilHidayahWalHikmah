import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Role, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';

// Baris 6 role sistem didefinisikan SATU-SATU di src/lib/roles-data.js
// (dipakai seed.js; jangan duplikasi di sini).

// GET - Ambil semua role (izin modul Kelola Role & Akses, aksi view)
export async function GET(request) {
  try {
    // Gate izin modul role (aksi view)
    const denied = await requirePermission(request, 'role', 'view');
    if (denied) return denied;

    const roles = await Role.findAll({ order: [['level', 'ASC'], ['id', 'ASC']] });

    return NextResponse.json({ success: true, data: roles });
  } catch (error) {
    console.error('Get roles error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// POST - Tambah role baru (izin modul Kelola Role & Akses, aksi write)
export async function POST(request) {
  try {
    // Gate izin modul role (aksi write)
    const denied = await requirePermission(request, 'role', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const body = await request.json();
    const { nama_role, deskripsi, akses_default, pin } = body;

    // PIN verification
    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    if (!nama_role) {
      return NextResponse.json({ success: false, pesan: 'Nama role wajib diisi' }, { status: 400 });
    }

    const existing = await Role.findOne({ where: { nama_role } });
    if (existing) {
      return NextResponse.json({ success: false, pesan: 'Nama role sudah ada' }, { status: 400 });
    }

    const role = await Role.create({
      nama_role,
      deskripsi: deskripsi || null,
      akses_default: akses_default || null,
      is_system: false,
      level: 99,
    });

    // Backup
    await createBackup('Tambah Role', 'roles', null, role.toJSON(), auth.user.id);

    // Kirim salinan email
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Role Baru Ditambahkan',
        deskripsi: `Role baru: ${nama_role}`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({ success: true, pesan: 'Role berhasil ditambahkan', data: role }, { status: 201 });
  } catch (error) {
    console.error('Create role error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
