import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { EmailServer, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { encryptSecret } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';

// PUT — Update email server (izin modul Notifikasi Email)
export async function PUT(request, { params }) {
  try {
    // Gate izin modul notifikasi_email (aksi write)
    const denied = await requirePermission(request, 'notifikasi_email', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });

    const { id } = await params;
    const server = await EmailServer.findByPk(id);
    if (!server) return NextResponse.json({ success: false, pesan: 'Server tidak ditemukan' }, { status: 404 });

    const body = await request.json();
    const { pin, nama, tipe, smtp_host, smtp_port, smtp_user, smtp_pass, smtp_from, smtp_secure, is_active } = body;

    // Verifikasi PIN
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    const dataSebelum = server.toJSON();
    // Salinan untuk log backup — password tidak pernah dicatat (terenkripsi/tersamarkan)
    const dataSebelumLog = { ...dataSebelum, smtp_pass: '(terenkripsi)' };

    // Update fields — smtp_pass baru disimpan TERENKRIPSI (AES-256-GCM)
    if (nama !== undefined) server.nama = nama;
    if (tipe !== undefined) server.tipe = tipe;
    if (smtp_host !== undefined) server.smtp_host = smtp_host;
    if (smtp_port !== undefined) server.smtp_port = smtp_port;
    if (smtp_user !== undefined) server.smtp_user = smtp_user;
    if (smtp_pass !== undefined && smtp_pass !== '') server.smtp_pass = encryptSecret(smtp_pass); // Kosong = tidak ubah
    if (smtp_from !== undefined) server.smtp_from = smtp_from;
    if (smtp_secure !== undefined) server.smtp_secure = smtp_secure;
    if (is_active !== undefined) server.is_active = is_active;

    await server.save();

    // Audit trail: perubahan kredensial wajib tercatat di tabel backups
    const dataSesudahLog = { ...server.toJSON(), smtp_pass: '(terenkripsi)' };
    await createBackup('Update Email Server', 'email_servers', dataSebelumLog, dataSesudahLog, auth.user.id);

    return NextResponse.json({
      success: true,
      pesan: `Server "${server.nama}" berhasil diperbarui`,
    });
  } catch (error) {
    console.error('Update email server error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// DELETE — Hapus email server (izin modul Notifikasi Email)
export async function DELETE(request, { params }) {
  try {
    // Gate izin modul notifikasi_email (aksi delete)
    const denied = await requirePermission(request, 'notifikasi_email', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });

    const body = await request.json().catch(() => ({}));
    const { pin } = body;
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    const { id } = await params;
    const server = await EmailServer.findByPk(id);
    if (!server) return NextResponse.json({ success: false, pesan: 'Server tidak ditemukan' }, { status: 404 });

    const dataSebelumLog = { ...server.toJSON(), smtp_pass: '(terenkripsi)' };

    const nama = server.nama;
    await server.destroy();

    // Audit trail: penghapusan kredensial wajib tercatat di tabel backups
    await createBackup('Hapus Email Server', 'email_servers', dataSebelumLog, null, auth.user.id);

    return NextResponse.json({ success: true, pesan: `Server "${nama}" berhasil dihapus` });
  } catch (error) {
    console.error('Delete email server error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
