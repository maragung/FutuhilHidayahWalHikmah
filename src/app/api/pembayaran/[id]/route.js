import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { PembayaranSPP, Santri, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup, resolveSppTransactionDate } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';
import { adjustSource, reverseAllForSource, updateSourceDate, SOURCE_TABLES } from '@/lib/ledger';

async function verifyPin(authUserId, pin) {
  const admin = await Admin.findByPk(authUserId);
  if (!admin) return { ok: false, status: 404, pesan: 'Admin tidak ditemukan' };
  if (!pin) return { ok: false, status: 400, pesan: 'PIN wajib diisi' };
  const valid = await admin.validPin(pin);
  if (!valid) return { ok: false, status: 403, pesan: 'PIN tidak valid' };
  return { ok: true, admin };
}

export async function GET(request, { params }) {
  try {
    // Gate izin modul bayar_spp (aksi view)
    const denied = await requirePermission(request, 'bayar_spp', 'view');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    const { id } = await params;
    const pembayaran = await PembayaranSPP.findByPk(id, {
      include: [
        { model: Santri, as: 'santri', attributes: ['id', 'nik', 'nama_lengkap', 'jilid'] },
        { model: Admin, as: 'admin', attributes: ['id', 'nama_lengkap', 'jabatan'] },
      ],
    });

    if (!pembayaran) return NextResponse.json({ success: false, pesan: 'Data pembayaran tidak ditemukan' }, { status: 404 });

    return NextResponse.json({ success: true, data: pembayaran });
  } catch (error) {
    console.error('Get pembayaran detail error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

export async function PUT(request, { params }) {
  let t;
  try {
    // Gate izin modul bayar_spp (aksi write)
    const denied = await requirePermission(request, 'bayar_spp', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });

    t = await sequelize.transaction();

    const { id } = await params;
    // Kunci baris pembayaran di dalam transaksi
    const pembayaran = await PembayaranSPP.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!pembayaran) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Data pembayaran tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = pembayaran.toJSON();
    const nominalLama = Number(pembayaran.nominal);
    const statusLama = pembayaran.status_bayar;
    const metodeLama = pembayaran.metode_bayar;

    // Validasi nominal (rupiah bulat positif)
    const nominalBaru = body.nominal !== undefined && body.nominal !== null ? Number(body.nominal) : nominalLama;
    if (!Number.isFinite(nominalBaru) || !Number.isInteger(nominalBaru) || nominalBaru <= 0) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Nominal tidak valid (harus bilangan bulat positif)' }, { status: 400 });
    }

    // Validasi periode: bulan 1-12 & tahun masuk akal
    const bulanBaru = body.bulan_spp !== undefined && body.bulan_spp !== null ? Number(body.bulan_spp) : Number(pembayaran.bulan_spp);
    if (!Number.isInteger(bulanBaru) || bulanBaru < 1 || bulanBaru > 12) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Bulan SPP harus antara 1 sampai 12' }, { status: 400 });
    }
    const tahunBaru = body.tahun_spp !== undefined && body.tahun_spp !== null ? Number(body.tahun_spp) : Number(pembayaran.tahun_spp);
    if (!Number.isInteger(tahunBaru) || tahunBaru < 2000 || tahunBaru > 2100) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Tahun SPP tidak valid' }, { status: 400 });
    }

    // Validasi metode bayar bila dikirim
    const metodeBaru = body.metode_bayar !== undefined && body.metode_bayar !== null ? body.metode_bayar : pembayaran.metode_bayar;
    if (!['Tunai', 'Transfer', 'Belum Lunas'].includes(metodeBaru)) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Metode bayar tidak valid' }, { status: 400 });
    }

    // Periode berubah? (dipakai untuk resolusi tanggal & geser tanggal ekonomi)
    const periodeBerubah =
      Number(dataSebelum.bulan_spp) !== bulanBaru ||
      Number(dataSebelum.tahun_spp) !== tahunBaru;

    // Tanggal bayar hanya di-resolve ulang saat PERIODE berubah — supaya
    // edit nominal/metode tidak menimpa tanggal ekonomi asli pembayaran
    // (bulan lampau tidak di-reset ke tanggal 1, bulan berjalan tidak
    // digeser ke "sekarang"). Saat periode tidak berubah, tanggal lama dipertahankan.
    const tglBaru = periodeBerubah
      ? resolveSppTransactionDate(tahunBaru, bulanBaru)
      : pembayaran.tgl_bayar;

    await pembayaran.update({
      nominal: nominalBaru,
      metode_bayar: metodeBaru,
      keterangan: body.keterangan !== undefined ? body.keterangan : pembayaran.keterangan,
      bulan_spp: bulanBaru,
      tahun_spp: tahunBaru,
      tgl_bayar: tglBaru,
    }, { transaction: t });

    // Geser tanggal ekonomi (tgl_transaksi) entri ledger milik sumber ini
    // saat PERIODE berubah — memperbaiki pelaporan periode tanpa menyentuh saldo.
    if (periodeBerubah) {
      await updateSourceDate(t, {
        sourceTable: SOURCE_TABLES.PEMBAYARAN_SPP,
        sourceId: pembayaran.id,
        tglBaru,
      });
    }

    // Penyesuaian nominal mengikuti SATU rumus delta kas — menggantikan logika
    // ADJ phantom lama yang membuat penyesuaian walau pembayaran belum pernah
    // masuk kas. Delta hanya dihitung dari status keanggotaan kas:
    //   delta = (akan masuk kas ? nominal baru : 0) − (sudah masuk kas ? nominal lama : 0)
    const sudahMasukKas = statusLama === 'lunas' && metodeLama !== 'Belum Lunas';
    const akanMasukKas = statusLama === 'lunas' && metodeBaru !== 'Belum Lunas';
    const delta = (akanMasukKas ? nominalBaru : 0) - (sudahMasukKas ? nominalLama : 0);
    if (delta !== 0) {
      await adjustSource(t, {
        sourceTable: SOURCE_TABLES.PEMBAYARAN_SPP,
        sourceId: pembayaran.id,
        delta,
        tglEkonomi: tglBaru,
        keterangan: `Penyesuaian nominal pembayaran ${pembayaran.kode_invoice}`,
        adminId: auth.user.id,
      });
    }

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Update Pembayaran SPP', 'pembayaran_spp', dataSebelum, pembayaran.toJSON(), auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Update Pembayaran SPP',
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
    if (error?.name === 'SequelizeUniqueConstraintError') {
      return NextResponse.json(
        { success: false, pesan: 'Periode SPP ini sudah ada untuk santri tersebut' },
        { status: 400 }
      );
    }
    console.error('Update pembayaran error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  let t;
  try {
    // Gate izin modul bayar_spp (aksi delete)
    const denied = await requirePermission(request, 'bayar_spp', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const pinCheck = await verifyPin(auth.user.id, body.pin);
    if (!pinCheck.ok) return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });

    t = await sequelize.transaction();

    const { id } = await params;
    // Kunci baris pembayaran di dalam transaksi
    const pembayaran = await PembayaranSPP.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!pembayaran) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Data pembayaran tidak ditemukan' }, { status: 404 });
    }

    const dataSebelum = pembayaran.toJSON();

    // Balikkan semua entri kas milik sumber ini — tanpa syarat manual.
    // Pembayaran belum_lunas yang tidak pernah masuk kas otomatis
    // tidak menghasilkan entri reversal apa pun.
    await reverseAllForSource(t, {
      sourceTable: SOURCE_TABLES.PEMBAYARAN_SPP,
      sourceId: pembayaran.id,
      keterangan: `Pembatalan pembayaran ${pembayaran.kode_invoice}`,
      adminId: auth.user.id,
    });

    await pembayaran.destroy({ transaction: t });

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Hapus Pembayaran SPP', 'pembayaran_spp', dataSebelum, null, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Hapus Pembayaran SPP',
        deskripsi: `Pembayaran ${dataSebelum.kode_invoice} dibatalkan`,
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
    console.error('Delete pembayaran error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
