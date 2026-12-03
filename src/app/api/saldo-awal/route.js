import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Admin, JurnalKas, Log } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { claimIdempotency, releaseGuard, respondWithGuard } from '@/lib/request-guard';
import { ValidationError, readDateValue, readOptionalText, readPositiveAmount } from '@/lib/request-validation';
import { requirePermission } from '@/lib/policy-guard';
import { postJournal, reverseAllForSource, ENTRY_TYPES, SALDO_AWAL_SOURCE_TABLE } from '@/lib/ledger';

// ============================================================
// Saldo awal pembukuan (opening balance).
//
// Untuk TPQ yang sudah lama berdiri: atur saldo kas awal per tanggal
// tertentu (biasanya tanggal lampau) TANPA memasukkan seluruh riwayat
// transaksi. Saldo awal ditulis sebagai entri jurnal_kas (source_table
// 'saldo_awal', source_id 0) lewat postJournal → semua laporan (jurnal,
// laporan periode, dashboard kas, saldo_awal_periode) otomatis benar.
//
// CATATAN: TIDAK ADA email notifikasi untuk aksi ini — keputusan
// terdokumentasi: ini aksi setup satu kali (bukan aksi keuangan
// berulang); email notifikasi hanya dikirim untuk aksi keuangan
// berulang. Audit tetap terjaga via Log + Backup.
// ============================================================

// Baca & rangkum seluruh entri saldo awal (urut id ASC).
// Dipakai GET (respons) maupun POST/PUT (cek ada-nya entri ORIGINAL).
async function ambilRiwayatSaldoAwal() {
  const rows = await JurnalKas.findAll({
    where: { source_table: SALDO_AWAL_SOURCE_TABLE },
    order: [['id', 'ASC']],
  });

  const riwayat = rows.map((row) => {
    const data = row.toJSON();
    return {
      id: data.id,
      jenis: data.jenis,
      nominal: Number(data.nominal),
      tgl_transaksi: data.tgl_transaksi ? new Date(data.tgl_transaksi).toISOString() : null,
      tanggal_aksi: data.tanggal_aksi ? new Date(data.tanggal_aksi).toISOString() : null,
      keterangan: data.keterangan ?? null,
      entry_type: data.entry_type ?? null,
    };
  });

  // Jumlah bersih entri (Masuk − Keluar) = saldo awal yang sedang berlaku
  const nominalAktif = riwayat.reduce(
    (total, item) => total + (item.jenis === 'Masuk' ? item.nominal : -item.nominal),
    0
  );

  // Entri ORIGINAL terakhir = saldo awal yang sedang berlaku
  // (riwayat lama hasil PUT sudah berpasangan ORIGINAL+REVERSAL).
  const entriAktif = [...riwayat].reverse().find((item) => item.entry_type === ENTRY_TYPES.ORIGINAL) || null;

  return { riwayat, nominalAktif, entriAktif };
}

// GET - Kondisi saldo awal pembukuan saat ini
export async function GET(request) {
  try {
    // Gate izin modul jurnal (aksi view)
    const denied = await requirePermission(request, 'jurnal', 'view');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const { riwayat, nominalAktif, entriAktif } = await ambilRiwayatSaldoAwal();

    return NextResponse.json({
      success: true,
      data: {
        ada: riwayat.some((item) => item.entry_type === ENTRY_TYPES.ORIGINAL),
        nominal_aktif: riwayat.length > 0 ? nominalAktif : 0,
        tgl: entriAktif ? entriAktif.tgl_transaksi : null,
        keterangan: entriAktif ? entriAktif.keterangan : null,
        riwayat,
      },
    });
  } catch (error) {
    console.error('Get saldo awal error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// POST - Atur saldo awal pembukuan (pertama kali)
export async function POST(request) {
  let t;
  let guard;
  try {
    // Gate izin modul jurnal (aksi write)
    const denied = await requirePermission(request, 'jurnal', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });

    const body = await request.json();
    const { nominal, tgl, keterangan, pin } = body;

    // Nominal harus rupiah bulat positif (readPositiveAmount masih
    // memperbolehkan 0/desimal — postJournal menolak nilai itu, tolak lebih awal)
    const nominalFinal = readPositiveAmount(nominal, 'Nominal');
    if (!Number.isInteger(nominalFinal) || nominalFinal <= 0) {
      throw new ValidationError('Nominal harus bilangan bulat positif (rupiah)');
    }

    // Tanggal ekonomi — tanggal lampau DIPERBOLEHKAN (inti fitur ini):
    // entri masuk ke periode laporan tanggal tersebut.
    const tanggal = readDateValue(tgl, 'Tanggal saldo awal');
    const keteranganText = readOptionalText(keterangan, { max: 255 });

    // PIN verification
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    const guardResult = await claimIdempotency({
      request,
      route: '/api/saldo-awal',
      actorScope: 'admin',
      actorId: auth.user.id,
      ttlMs: 15 * 60 * 1000,
      payload: {
        nominal: nominalFinal,
        tgl: tanggal.toISOString(),
        keterangan: keteranganText,
      },
    });
    if (!guardResult.success) {
      return guardResult.response;
    }
    guard = guardResult.guard;

    t = await sequelize.transaction();

    // Hanya boleh ada satu entri ORIGINAL saldo awal — penggantian
    // lewat PUT (agar riwayat tetap auditable). Cek dilakukan DI DALAM
    // transaksi dengan lock baris supaya POST/PUT bersamaan tidak
    // keduanya lolos cek (race condition → dua entri ORIGINAL aktif).
    const sudahAdaOriginal = await JurnalKas.findOne({
      where: {
        source_table: SALDO_AWAL_SOURCE_TABLE,
        entry_type: ENTRY_TYPES.ORIGINAL,
      },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (sudahAdaOriginal) {
      await t.rollback();
      return respondWithGuard(
        guard,
        { success: false, pesan: 'Saldo awal pembukuan sudah diatur. Gunakan tombol ubah untuk menggantinya.' },
        409
      );
    }

    const entry = await postJournal(t, {
      sourceTable: SALDO_AWAL_SOURCE_TABLE,
      sourceId: 0,
      entryType: ENTRY_TYPES.ORIGINAL,
      jenis: 'Masuk',
      nominal: nominalFinal,
      tglEkonomi: tanggal,
      keterangan: keteranganText || 'Saldo awal pembukuan',
      adminId: auth.user.id,
    });

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Atur Saldo Awal Pembukuan', 'jurnal_kas', null, entry.toJSON(), auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }

    // Log audit (tanpa email — lihat catatan di atas file)
    try {
      await Log.create({
        level: 'INFO',
        context: 'SALDO_AWAL',
        message: `[${auth.user.username}] Atur saldo awal pembukuan Rp ${nominalFinal.toLocaleString('id-ID')} per ${tanggal.toISOString().slice(0, 10)}`,
        detail: JSON.stringify({
          jurnal_id: entry.id,
          nominal: nominalFinal,
          tgl: tanggal.toISOString(),
          keterangan: keteranganText,
        }),
      });
    } catch (logErr) {
      console.error('Gagal menulis log saldo awal:', logErr);
    }

    return respondWithGuard(guard, { success: true, pesan: 'Saldo awal pembukuan berhasil diatur', data: entry }, 201);
  } catch (error) {
    // Rollback hanya bila transaksi masih terbuka (bukan sudah commit)
    if (t && !t.finished) {
      try { await t.rollback(); } catch (_) {}
    }
    if (error instanceof ValidationError) {
      return guard
        ? respondWithGuard(guard, { success: false, pesan: error.message }, 400)
        : NextResponse.json({ success: false, pesan: error.message }, { status: 400 });
    }
    await releaseGuard(guard);
    console.error('Atur saldo awal error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}

// PUT - Ubah saldo awal pembukuan (REVERSAL entri lama + ORIGINAL baru)
export async function PUT(request) {
  let t;
  let guard;
  try {
    // Gate izin modul jurnal (aksi write)
    const denied = await requirePermission(request, 'jurnal', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });

    const body = await request.json();
    const { nominal, tgl, keterangan, pin } = body;

    // Validasi sama dengan POST
    const nominalFinal = readPositiveAmount(nominal, 'Nominal');
    if (!Number.isInteger(nominalFinal) || nominalFinal <= 0) {
      throw new ValidationError('Nominal harus bilangan bulat positif (rupiah)');
    }
    const tanggal = readDateValue(tgl, 'Tanggal saldo awal');
    const keteranganText = readOptionalText(keterangan, { max: 255 });

    // PIN verification
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    const guardResult = await claimIdempotency({
      request,
      route: '/api/saldo-awal',
      actorScope: 'admin',
      actorId: auth.user.id,
      ttlMs: 15 * 60 * 1000,
      payload: {
        nominal: nominalFinal,
        tgl: tanggal.toISOString(),
        keterangan: keteranganText,
      },
    });
    if (!guardResult.success) {
      return guardResult.response;
    }
    guard = guardResult.guard;

    t = await sequelize.transaction();

    // Ubah hanya masuk akal bila saldo awal memang sudah pernah diatur.
    // Cek dilakukan DI DALAM transaksi dengan lock baris (anti race
    // dengan POST bersamaan) — bila belum ada, rollback lalu 404.
    const sudahAdaOriginal = await JurnalKas.findOne({
      where: {
        source_table: SALDO_AWAL_SOURCE_TABLE,
        entry_type: ENTRY_TYPES.ORIGINAL,
      },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!sudahAdaOriginal) {
      await t.rollback();
      return respondWithGuard(
        guard,
        { success: false, pesan: 'Belum ada saldo awal pembukuan yang diatur' },
        404
      );
    }

    // (a) Balikkan SEMUA entri saldo awal lama (ORIGINAL + entri hasil
    //     PUT sebelumnya). Rantai saldo_berjalan tetap utuh — riwayat
    //     lama tetap terlihat sebagai pasangan ORIGINAL+REVERSAL.
    await reverseAllForSource(t, {
      sourceTable: SALDO_AWAL_SOURCE_TABLE,
      sourceId: 0,
      keterangan: 'Penggantian saldo awal pembukuan',
      adminId: auth.user.id,
    });

    // (b) Tulis entri ORIGINAL baru dengan nilai baru
    const entry = await postJournal(t, {
      sourceTable: SALDO_AWAL_SOURCE_TABLE,
      sourceId: 0,
      entryType: ENTRY_TYPES.ORIGINAL,
      jenis: 'Masuk',
      nominal: nominalFinal,
      tglEkonomi: tanggal,
      keterangan: keteranganText || 'Saldo awal pembukuan',
      adminId: auth.user.id,
    });

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Ubah Saldo Awal Pembukuan', 'jurnal_kas', null, entry.toJSON(), auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }

    // Log audit (tanpa email — lihat catatan di atas file)
    try {
      await Log.create({
        level: 'INFO',
        context: 'SALDO_AWAL',
        message: `[${auth.user.username}] Ubah saldo awal pembukuan Rp ${nominalFinal.toLocaleString('id-ID')} per ${tanggal.toISOString().slice(0, 10)}`,
        detail: JSON.stringify({
          jurnal_id: entry.id,
          nominal: nominalFinal,
          tgl: tanggal.toISOString(),
          keterangan: keteranganText,
        }),
      });
    } catch (logErr) {
      console.error('Gagal menulis log saldo awal:', logErr);
    }

    return respondWithGuard(guard, { success: true, pesan: 'Saldo awal pembukuan berhasil diubah', data: entry }, 200);
  } catch (error) {
    // Rollback hanya bila transaksi masih terbuka (bukan sudah commit)
    if (t && !t.finished) {
      try { await t.rollback(); } catch (_) {}
    }
    if (error instanceof ValidationError) {
      return guard
        ? respondWithGuard(guard, { success: false, pesan: error.message }, 400)
        : NextResponse.json({ success: false, pesan: error.message }, { status: 400 });
    }
    await releaseGuard(guard);
    console.error('Ubah saldo awal error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
