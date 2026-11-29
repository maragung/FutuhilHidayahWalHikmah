import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import Admin from '@/lib/models/Admin';
import Role from '@/lib/models/Role';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';

// Level role dari tabel roles — makin kecil makin tinggi kedudukannya
// (0=Developer, 1=Pimpinan TPQ, dst.). Jabatan tanpa baris roles
// (mis. jabatan lama) dianggap paling rendah (99) agar tidak bisa
// dipakai untuk melewati hierarki.
async function getRoleLevel(jabatan) {
  if (!jabatan) return 99;
  const role = await Role.findOne({ where: { nama_role: jabatan } });
  return role?.level ?? 99;
}

// GET - Ambil semua admin (izin modul Kelola Admin, aksi view)
export async function GET(request) {
  try {
    // Gate izin modul kelola_admin (aksi view)
    const denied = await requirePermission(request, 'kelola_admin', 'view');
    if (denied) return denied;

    const admins = await Admin.findAll({
      attributes: ['id', 'username', 'nama_lengkap', 'jabatan', 'email', 'is_active', 'akses', 'created_at'],
      order: [['nama_lengkap', 'ASC']],
    });

    return NextResponse.json({
      success: true,
      data: admins,
    });
  } catch (error) {
    console.error('Get admins error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// POST - Tambah admin baru (izin modul Kelola Admin, aksi write)
export async function POST(request) {
  try {
    // Gate izin modul kelola_admin (aksi write)
    const denied = await requirePermission(request, 'kelola_admin', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { nama_lengkap, jabatan, email, username, password, pin: adminPin, akses } = body;

    // PIN verification for the action
    const currentAdmin = await Admin.findByPk(auth.user.id);
    if (!currentAdmin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    if (!body.verify_pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await currentAdmin.validPin(body.verify_pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    if (!nama_lengkap || !jabatan || !email || !password || !username) {
      return NextResponse.json(
        { success: false, pesan: 'Nama lengkap, jabatan, username, email, dan password wajib diisi' },
        { status: 400 }
      );
    }

    // PIN admin baru wajib diisi (6 digit) — tidak ada lagi PIN default
    if (!adminPin || !/^\d{6}$/.test(String(adminPin))) {
      return NextResponse.json(
        { success: false, pesan: 'PIN wajib diisi (6 digit)' },
        { status: 400 }
      );
    }

    const normalizedUsername = (username || email.split('@')[0] || '').trim().toLowerCase();
    if (!normalizedUsername || normalizedUsername.length < 3) {
      return NextResponse.json(
        { success: false, pesan: 'Username minimal 3 karakter' },
        { status: 400 }
      );
    }

    // Cek email sudah ada
    const existing = await Admin.findOne({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { success: false, pesan: 'Email sudah terdaftar' },
        { status: 400 }
      );
    }

    const existingUsername = await Admin.findOne({ where: { username: normalizedUsername } });
    if (existingUsername) {
      return NextResponse.json(
        { success: false, pesan: 'Username sudah terdaftar' },
        { status: 400 }
      );
    }

    // Hierarki level (dari tabel roles): akun baru tidak boleh memiliki
    // role yang lebih tinggi dari pelaku (level lebih kecil = lebih tinggi).
    // Pimpinan TPQ (1) mis. tidak bisa membuat akun Developer (0).
    const [levelPelaku, levelJabatanBaru] = await Promise.all([
      getRoleLevel(auth.user.jabatan),
      getRoleLevel(jabatan),
    ]);
    if (levelJabatanBaru < levelPelaku) {
      return NextResponse.json(
        { success: false, pesan: 'Tidak dapat membuat admin dengan role lebih tinggi dari jabatan Anda' },
        { status: 403 }
      );
    }

    const admin = await Admin.create({
      nama_lengkap,
      jabatan,
      username: normalizedUsername,
      email,
      password,
      pin: adminPin,
      akses: akses || null,
      is_active: true,
    });

    // Backup
    await createBackup('Tambah Admin', 'admins', null, {
      id: admin.id,
      nama_lengkap: admin.nama_lengkap,
      jabatan: admin.jabatan,
      email: admin.email,
    }, auth.user.id);

    // Kirim salinan ke semua admin
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Admin Baru Ditambahkan',
        deskripsi: `Admin baru: ${admin.nama_lengkap} (${admin.jabatan})`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({
      success: true,
      pesan: 'Admin berhasil ditambahkan. Minta admin mengatur PIN via halaman Akun.',
      data: {
        id: admin.id,
        username: admin.username,
        nama_lengkap: admin.nama_lengkap,
        jabatan: admin.jabatan,
        email: admin.email,
      },
    }, { status: 201 });
  } catch (error) {
    console.error('Create admin error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
