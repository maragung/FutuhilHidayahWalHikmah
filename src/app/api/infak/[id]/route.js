import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { InfakSedekah, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';
import { adjustSource, reverseAllForSource, updateSourceDate, SOURCE_TABLES } from '@/lib/ledger';

async function verifyPin(adminId, pin) {
  const admin = await Admin.findByPk(adminId);
  if (!admin) return { ok: false, status: 404, pesan: 'Admin tidak ditemukan' };
  if (!pin) return { ok: false, status: 400, pesan: 'PIN wajib diisi' };
  const valid = await admin.validPin(pin);
  if (!valid) return { ok: false, status: 403, pesan: 'PIN tidak valid' };
  return { ok: true };
}

export async function PUT(request, { params }) {
  let t;
  try {
    // Gate izin modul infak (aksi write)
    const denied = await requirePermission(request, 'infak', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    const body = await request.json();
    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });

    t = await sequelize.transaction();

    const { id } = await params;
    // Kunci baris infak di dalam transaksi
    const infak = await InfakSedekah.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!infak) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Data infak tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = infak.toJSON();
    const nominalLama = Number(infak.nominal);
    const nominalBaru = body.nominal !== undefined && body.nominal !== null ? Number(body.nominal) : nominalLama;

    // Validasi nominal: rupiah bulat positif — tolak NaN/negatif/nol.
    // (Catatan: readPositiveAmount lama memperbolehkan 0, tapi ledger kas
    // menolak nominal 0 supaya saldo & rekonsiliasi tetap konsisten.)
    if (!Number.isFinite(nominalBaru) || !Number.isInteger(nominalBaru) || nominalBaru <= 0) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Nominal tidak valid (harus bilangan bulat positif)' }, { status: 400 });
    }

    // Validasi tanggal terima bila dikirim
    let tglTerimaBaru = infak.tgl_terima;
    if (body.tgl_terima !== undefined && body.tgl_terima !== null && String(body.tgl_terima).trim() !== '') {
      const parsed = new Date(body.tgl_terima);
      if (Number.isNaN(parsed.getTime())) {
        await t.rollback();
        return NextResponse.json({ success: false, pesan: 'Tanggal terima tidak valid' }, { status: 400 });
      }
      tglTerimaBaru = parsed;
    }

    await infak.update({
      nama_donatur: body.nama_donatur || infak.nama_donatur,
      nominal: nominalBaru,
      catatan: body.catatan !== undefined ? body.catatan : infak.catatan,
      tgl_terima: tglTerimaBaru,
    }, { transaction: t });

    // Geser tanggal ekonomi entri ledger milik sumber ini bila tanggal berubah
    const waktuLama = dataSebelum.tgl_terima ? new Date(dataSebelum.tgl_terima).getTime() : null;
    const waktuBaru = new Date(tglTerimaBaru).getTime();
    if (waktuLama !== waktuBaru) {
      await updateSourceDate(t, {
        sourceTable: SOURCE_TABLES.INFAK_SEDEKAH,
        sourceId: infak.id,
        tglBaru: tglTerimaBaru,
      });
    }

    // Penyesuaian delta kas (infak = pemasukan, delta = nominal baru − lama)
    const delta = nominalBaru - nominalLama;
    if (delta !== 0) {
      await adjustSource(t, {
        sourceTable: SOURCE_TABLES.INFAK_SEDEKAH,
        sourceId: infak.id,
        delta,
        tglEkonomi: tglTerimaBaru,
        keterangan: `Penyesuaian infak ${infak.kode_transaksi}`,
        adminId: auth.user.id,
      });
    }

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Update Infak/Sedekah', 'infak_sedekah', dataSebelum, infak.toJSON(), auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Update Infak/Sedekah',
        deskripsi: `Transaksi ${infak.kode_transaksi} diperbarui`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({ success: true, pesan: 'Infak berhasil diperbarui', data: infak });
  } catch (error) {
    // Rollback hanya bila transaksi masih terbuka (bukan sudah commit)
    if (t && !t.finished) {
      try { await t.rollback(); } catch (_) {}
    }
    console.error('Update infak error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  let t;
  try {
    // Gate izin modul infak (aksi delete)
    const denied = await requirePermission(request, 'infak', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    const body = await request.json();
    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });

    t = await sequelize.transaction();

    const { id } = await params;
    // Kunci baris infak di dalam transaksi
    const infak = await InfakSedekah.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!infak) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Data infak tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = infak.toJSON();

    // Balikkan semua entri kas milik sumber ini (ORIGINAL + ADJUSTMENT);
    // nominal reversal akurat karena dihitung dari entri jurnal.
    await reverseAllForSource(t, {
      sourceTable: SOURCE_TABLES.INFAK_SEDEKAH,
      sourceId: infak.id,
      keterangan: `Pembatalan infak ${infak.kode_transaksi}`,
      adminId: auth.user.id,
    });

    await infak.destroy({ transaction: t });
    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Hapus Infak/Sedekah', 'infak_sedekah', dataSebelum, null, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Hapus Infak/Sedekah',
        deskripsi: `Transaksi ${dataSebelum.kode_transaksi} dihapus`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({ success: true, pesan: 'Infak berhasil dihapus' });
  } catch (error) {
    // Rollback hanya bila transaksi masih terbuka (bukan sudah commit)
    if (t && !t.finished) {
      try { await t.rollback(); } catch (_) {}
    }
    console.error('Delete infak error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
