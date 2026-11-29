import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import Admin from '@/lib/models/Admin';
import sequelize from '@/lib/db';

export async function GET(request) {
  try {

    const auth = await verifyAuth(request);

    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const admin = await Admin.findByPk(auth.user.id, {
      attributes: ['id', 'username', 'nama_lengkap', 'jabatan', 'email', 'is_active', 'terima_email_perubahan', 'akses'],
    });

    if (!admin) {
      return NextResponse.json(
        { success: false, pesan: 'Admin tidak ditemukan' },
        { status: 404 }
      );
    }

    // Admin nonaktif tidak boleh memakai sesi (verifyAuth seharusnya sudah
    // menolak — ini lapis kedua agar konsisten)
    if (!admin.is_active) {
      return NextResponse.json(
        { success: false, pesan: 'Akun tidak aktif' },
        { status: 403 }
      );
    }

    // akses sudah diparse oleh getter model (object atau null)
    return NextResponse.json({
      success: true,
      user: admin,
      data: admin,
    });
  } catch (error) {
    console.error('Me error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
