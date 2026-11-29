import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import sequelize from '@/lib/db';
import { kirimEmailTest, getEmailConfigStatus } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';

// GET - Cek status konfigurasi email (izin modul Notifikasi Email, aksi view)
export async function GET(request) {
  try {
    // Gate izin modul notifikasi_email (aksi view)
    const denied = await requirePermission(request, 'notifikasi_email', 'view');
    if (denied) return denied;

    const status = await getEmailConfigStatus();

    return NextResponse.json({ success: true, data: status });
  } catch (error) {
    console.error('Get email status error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// POST - Kirim email test (izin modul Notifikasi Email, aksi write)
export async function POST(request) {
  try {
    // Gate izin modul notifikasi_email (aksi write)
    const denied = await requirePermission(request, 'notifikasi_email', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const toEmail = body.email || auth.user.email;

    if (!toEmail) {
      return NextResponse.json({ success: false, pesan: 'Email tujuan tidak ditemukan' }, { status: 400 });
    }

    const result = await kirimEmailTest(toEmail);

    if (result.success) {
      return NextResponse.json({
        success: true,
        pesan: `Email test berhasil dikirim ke ${toEmail}`,
        messageId: result.messageId,
        server: result.server,
      });
    } else {
      return NextResponse.json({
        success: false,
        pesan: result.error || result.message || 'Gagal mengirim email test',
      }, { status: 500 });
    }
  } catch (error) {
    console.error('Test email error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
