import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Pengeluaran, Admin } from '@/lib/models';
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
    console.log('[PUT /api/pengeluaran/:id] Starting update...');

    // Gate izin modul pengeluaran (aksi write)
    const denied = await requirePermission(request, 'pengeluaran', 'write');
    if (denied) return denied;

    console.log('[PUT /api/pengeluaran/:id] Database authenticated');

    const auth = await verifyAuth(request);
    if (!auth.success) {
      console.log('[PUT /api/pengeluaran/:id] Auth failed:', auth.error);
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }
    console.log('[PUT /api/pengeluaran/:id] Auth success, user:', auth.user.id);

    const body = await request.json();
    console.log('[PUT /api/pengeluaran/:id] Request body:', body);

    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) {
      console.log('[PUT /api/pengeluaran/:id] PIN check failed:', pinCheck.pesan);
      return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });
    }
    console.log('[PUT /api/pengeluaran/:id] PIN verified');

    t = await sequelize.transaction();
    console.log('[PUT /api/pengeluaran/:id] Transaction started');

    const { id } = await params;
    console.log('[PUT /api/pengeluaran/:id] Looking for pengeluaran with id:', id);

    // Kunci baris (lock) supaya ubah nominal/tanggal tidak balapan
    // dengan penulisan ledger lain untuk sumber yang sama
    const pengeluaran = await Pengeluaran.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!pengeluaran) {
      await t.rollback();
      console.log('[PUT /api/pengeluaran/:id] Pengeluaran not found');
      return NextResponse.json({ success: false, pesan: 'Data pengeluaran tidak ditemukan' }, { status: 404 });
    }
    console.log('[PUT /api/pengeluaran/:id] Pengeluaran found:', pengeluaran.toJSON());

    const dataSebelum = pengeluaran.toJSON();
    const nominalLama = Number(pengeluaran.nominal);
    const nominalBaru = body.nominal !== undefined ? Number(body.nominal) : nominalLama;

    // Validasi nominal: harus rupiah bulat positif
    if (!Number.isFinite(nominalBaru) || !Number.isInteger(nominalBaru) || nominalBaru <= 0) {
      await t.rollback();
      console.log('[PUT /api/pengeluaran/:id] Invalid nominal:', nominalBaru);
      return NextResponse.json({ success: false, pesan: 'Nominal tidak valid (harus bilangan bulat positif)' }, { status: 400 });
    }

    // Siapkan data update
    const updateData = {
      judul: body.judul || pengeluaran.judul,
      kategori: body.kategori || pengeluaran.kategori,
      nominal: nominalBaru,
      catatan: body.catatan !== undefined ? body.catatan : pengeluaran.catatan,
    };

    // Validasi & normalisasi tanggal keluar (DATEONLY, format YYYY-MM-DD).
    // Tanggal invalid TIDAK lagi di-silent-ignore — langsung 400.
    const tglLamaStr = String(dataSebelum.tgl_keluar || '').substring(0, 10);
    let tanggalBerubah = false;
    if (body.tgl_keluar !== undefined && body.tgl_keluar !== null && String(body.tgl_keluar).trim() !== '') {
      const dateStr = String(body.tgl_keluar).substring(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        await t.rollback();
        console.warn('[PUT /api/pengeluaran/:id] Date format mismatch:', body.tgl_keluar);
        return NextResponse.json({ success: false, pesan: 'Tanggal keluar tidak valid (format YYYY-MM-DD)' }, { status: 400 });
      }
      const parsedDate = new Date(`${dateStr}T00:00:00`);
      if (Number.isNaN(parsedDate.getTime())) {
        await t.rollback();
        console.warn('[PUT /api/pengeluaran/:id] Invalid date value:', body.tgl_keluar);
        return NextResponse.json({ success: false, pesan: 'Tanggal keluar tidak valid' }, { status: 400 });
      }
      updateData.tgl_keluar = dateStr;
      tanggalBerubah = dateStr !== tglLamaStr;
      console.log('[PUT /api/pengeluaran/:id] Date formatted and validated:', dateStr);
    }

    console.log('[PUT /api/pengeluaran/:id] Updating with data:', updateData);
    await pengeluaran.update(updateData, { transaction: t });
    console.log('[PUT /api/pengeluaran/:id] Update successful');

    // ── Penyesuaian ledger (BUG UTAMA: dulu perubahan nominal/tanggal tidak
    //    pernah disesuaikan ke jurnal kas — komentar "No journal adjustment
    //    needed" sudah dihapus dan logika dibangun ulang dengan ledger) ──

    // 1) Bila tanggal berubah: geser tanggal ekonomi entri ORIGINAL & ADJUSTMENT
    //    milik sumber ini (perbaiki pelaporan periode, saldo tidak tersentuh)
    if (tanggalBerubah) {
      await updateSourceDate(t, {
        sourceTable: SOURCE_TABLES.PENGGELUARAN,
        sourceId: pengeluaran.id,
        tglBaru: new Date(`${updateData.tgl_keluar}T00:00:00`),
      });
    }

    // 2) Bila nominal berubah: catat entri ADJUSTMENT sebesar delta KAS.
    //    Pengeluaran mengurangi kas, jadi kenaikan nominal = kas berkurang.
    //    delta kas = kontribusi kas baru − kontribusi kas lama
    //              = (−nominalBaru) − (−nominalLama) = nominalLama − nominalBaru
    const deltaKas = nominalLama - nominalBaru;
    if (deltaKas !== 0) {
      const tanggalRef = updateData.tgl_keluar || tglLamaStr;
      let tglEkonomi = tanggalRef ? new Date(`${tanggalRef}T00:00:00`) : new Date();
      if (Number.isNaN(tglEkonomi.getTime())) tglEkonomi = new Date();

      await adjustSource(t, {
        sourceTable: SOURCE_TABLES.PENGGELUARAN,
        sourceId: pengeluaran.id,
        delta: deltaKas,
        tglEkonomi,
        keterangan: `Penyesuaian pengeluaran ${pengeluaran.kode_pengeluaran}`,
        adminId: auth.user.id,
      });
    }

    console.log('[PUT /api/pengeluaran/:id] Committing transaction...');
    await t.commit();
    console.log('[PUT /api/pengeluaran/:id] Transaction committed');

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Update Pengeluaran', 'pengeluaran', dataSebelum, pengeluaran.toJSON(), auth.user.id);
      console.log('[PUT /api/pengeluaran/:id] Backup created');
    } catch (backupErr) {
      console.error('[PUT /api/pengeluaran/:id] Gagal membuat backup:', backupErr);
    }

    try {
      console.log('[PUT /api/pengeluaran/:id] Sending email notification...');
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Update Pengeluaran',
        deskripsi: `Pengeluaran ${pengeluaran.kode_pengeluaran} diperbarui`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
      console.log('[PUT /api/pengeluaran/:id] Email notification sent');
    } catch (emailErr) {
      console.error('[PUT /api/pengeluaran/:id] Failed to send email:', emailErr);
    }

    console.log('[PUT /api/pengeluaran/:id] Success!');
    return NextResponse.json({ success: true, pesan: 'Pengeluaran berhasil diperbarui', data: pengeluaran });
  } catch (error) {
    console.error('[PUT /api/pengeluaran/:id] ERROR:', error);
    console.error('[PUT /api/pengeluaran/:id] Error stack:', error.stack);
    if (t) {
      console.log('[PUT /api/pengeluaran/:id] Rolling back transaction...');
      await t.rollback();
    }
    return NextResponse.json({
      success: false,
      pesan: 'Terjadi kesalahan server: ' + (error.message || 'Unknown error'),
      error: process.env.NODE_ENV === 'development' ? error.stack : undefined
    }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  let t;
  try {
    // Gate izin modul pengeluaran (aksi delete)
    const denied = await requirePermission(request, 'pengeluaran', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    const body = await request.json();
    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });

    t = await sequelize.transaction();

    const { id } = await params;
    const pengeluaran = await Pengeluaran.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!pengeluaran) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Data pengeluaran tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = pengeluaran.toJSON();

    // Balikkan SEMUA entri kas untuk sumber ini (ORIGINAL + ADJUSTMENT).
    // Nominal reversal otomatis akurat karena dihitung dari entri jurnal,
    // bukan dari nominal tabel pengeluaran yang bisa sudah berubah.
    await reverseAllForSource(t, {
      sourceTable: SOURCE_TABLES.PENGGELUARAN,
      sourceId: pengeluaran.id,
      keterangan: `Pembatalan pengeluaran ${pengeluaran.kode_pengeluaran}`,
      adminId: auth.user.id,
    });

    await pengeluaran.destroy({ transaction: t });
    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Hapus Pengeluaran', 'pengeluaran', dataSebelum, null, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Hapus Pengeluaran',
        deskripsi: `Pengeluaran ${dataSebelum.kode_pengeluaran} dihapus`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({ success: true, pesan: 'Pengeluaran berhasil dihapus' });
  } catch (error) {
    if (t) await t.rollback();
    console.error('Delete pengeluaran error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
