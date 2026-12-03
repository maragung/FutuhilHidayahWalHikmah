import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { PembayaranLain, Santri, Kegiatan, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';
import {
  adjustSource,
  reverseAllForSource,
  updateSourceDate,
  getEntriesForSource,
  ENTRY_TYPES,
  SOURCE_TABLES,
} from '@/lib/ledger';

// GET - Detail pembayaran lain
export async function GET(request, { params }) {
  try {
    // Gate izin modul pembayaran_lain (aksi view)
    const denied = await requirePermission(request, 'pembayaran_lain', 'view');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const { id } = await params;
    const pembayaran = await PembayaranLain.findByPk(id, {
      include: [
        { model: Santri, as: 'santri', attributes: ['nik', 'nama_lengkap', 'jilid', 'is_subsidi'] },
        { model: Kegiatan, as: 'kegiatan', attributes: ['nama_kegiatan', 'nominal'] },
        { model: Admin, as: 'admin', attributes: ['nama_lengkap'] },
      ],
    });

    if (!pembayaran) {
      return NextResponse.json({ success: false, pesan: 'Pembayaran tidak ditemukan' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: pembayaran });
  } catch (error) {
    console.error('Get pembayaran lain detail error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// DELETE - Hapus pembayaran lain (soft)
export async function DELETE(request, { params }) {
  let t;
  try {
    // Gate izin modul pembayaran_lain (aksi delete)
    const denied = await requirePermission(request, 'pembayaran_lain', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });

    const body = await request.json();
    if (!body.pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(body.pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    t = await sequelize.transaction();

    const { id } = await params;
    const pembayaran = await PembayaranLain.findByPk(id, {
      include: [{ model: Kegiatan, as: 'kegiatan', attributes: ['gabung_saldo_utama', 'nama_kegiatan'] }],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!pembayaran) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Pembayaran tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = pembayaran.toJSON();

    // Balikkan semua entri kas milik sumber ini. Flag gabung_saldo_utama
    // TIDAK dibaca ulang di sini — keputusan sudah dibekukan saat pembuatan;
    // pembayaran untuk kegiatan non-gabung tidak punya entri kas, jadi
    // reverseAllForSource otomatis tidak membuat apa pun.
    await reverseAllForSource(t, {
      sourceTable: SOURCE_TABLES.PEMBAYARAN_LAIN,
      sourceId: pembayaran.id,
      keterangan: `Pembatalan pembayaran kegiatan ${pembayaran.kegiatan?.nama_kegiatan || ''}`.trim(),
      adminId: auth.user.id,
    });

    await pembayaran.destroy({ transaction: t });

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Hapus Pembayaran Lain', 'pembayaran_lain', dataSebelum, null, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Hapus Pembayaran Lain',
        deskripsi: `Pembayaran ${dataSebelum.kode_invoice} dihapus`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({ success: true, pesan: 'Pembayaran berhasil dihapus' });
  } catch (error) {
    // Rollback hanya bila transaksi masih terbuka (bukan sudah commit)
    if (t && !t.finished) {
      try { await t.rollback(); } catch (_) {}
    }
    console.error('Delete pembayaran lain error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// PUT - Update pembayaran lain
export async function PUT(request, { params }) {
  let t;
  try {
    // Gate izin modul pembayaran_lain (aksi write)
    const denied = await requirePermission(request, 'pembayaran_lain', 'write');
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
    if (!body.pin) {
      return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    }
    const pinValid = await admin.validPin(body.pin);
    if (!pinValid) {
      return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });
    }

    t = await sequelize.transaction();

    const { id: pembayaranId } = await params;
    const pembayaran = await PembayaranLain.findByPk(pembayaranId, {
      include: [{ model: Kegiatan, as: 'kegiatan', attributes: ['gabung_saldo_utama', 'nama_kegiatan'] }],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!pembayaran) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Pembayaran tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = pembayaran.toJSON();
    const nominalLama = Number(pembayaran.nominal);
    const nominalBaru = body.nominal !== undefined && body.nominal !== null ? Number(body.nominal) : nominalLama;

    // Validasi nominal: rupiah bulat positif (tolak NaN/negatif/nol/desimal)
    if (!Number.isFinite(nominalBaru) || !Number.isInteger(nominalBaru) || nominalBaru <= 0) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Nominal tidak valid (harus bilangan bulat positif)' }, { status: 400 });
    }

    // Validasi tanggal bayar bila dikirim
    let tglBayarBaru = pembayaran.tgl_bayar;
    if (body.tgl_bayar !== undefined && body.tgl_bayar !== null && String(body.tgl_bayar).trim() !== '') {
      const parsed = new Date(body.tgl_bayar);
      if (Number.isNaN(parsed.getTime())) {
        await t.rollback();
        return NextResponse.json({ success: false, pesan: 'Tanggal bayar tidak valid' }, { status: 400 });
      }
      tglBayarBaru = parsed;
    }

    await pembayaran.update({
      nominal: nominalBaru,
      metode_bayar: body.metode_bayar || pembayaran.metode_bayar,
      keterangan: body.keterangan !== undefined ? body.keterangan : pembayaran.keterangan,
      tgl_bayar: tglBayarBaru,
    }, { transaction: t });

    // Penyesuaian ledger HANYA bila entri ORIGINAL sumber ini memang ada
    // (pembayaran untuk kegiatan non-gabung tidak pernah masuk kas).
    const entri = await getEntriesForSource(t, {
      sourceTable: SOURCE_TABLES.PEMBAYARAN_LAIN,
      sourceId: pembayaran.id,
    });
    const adaOriginal = entri.some((e) => e.entry_type === ENTRY_TYPES.ORIGINAL);
    if (adaOriginal) {
      // Geser tanggal ekonomi entri ledger bila tanggal bayar berubah
      const waktuLama = dataSebelum.tgl_bayar ? new Date(dataSebelum.tgl_bayar).getTime() : null;
      const waktuBaru = new Date(tglBayarBaru).getTime();
      if (waktuLama !== waktuBaru) {
        await updateSourceDate(t, {
          sourceTable: SOURCE_TABLES.PEMBAYARAN_LAIN,
          sourceId: pembayaran.id,
          tglBaru: tglBayarBaru,
        });
      }

      // Penyesuaian delta kas (pembayaran kegiatan = pemasukan)
      const delta = nominalBaru - nominalLama;
      if (delta !== 0) {
        await adjustSource(t, {
          sourceTable: SOURCE_TABLES.PEMBAYARAN_LAIN,
          sourceId: pembayaran.id,
          delta,
          tglEkonomi: tglBayarBaru,
          keterangan: `Penyesuaian pembayaran kegiatan ${pembayaran.kegiatan?.nama_kegiatan || ''}`.trim(),
          adminId: auth.user.id,
        });
      }
    }

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Update Pembayaran Lain', 'pembayaran_lain', dataSebelum, pembayaran.toJSON(), auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Update Pembayaran Lain',
        deskripsi: `Pembayaran ${pembayaran.kode_invoice} diperbarui`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({ success: true, pesan: 'Pembayaran berhasil diperbarui', data: pembayaran });
  } catch (error) {
    // Rollback hanya bila transaksi masih terbuka (bukan sudah commit)
    if (t && !t.finished) {
      try { await t.rollback(); } catch (_) {}
    }
    console.error('Update pembayaran lain error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
