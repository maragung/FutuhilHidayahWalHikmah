import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Pengeluaran, Admin, Log } from '@/lib/models';
import sequelize from '@/lib/db';
import { Op } from 'sequelize';
import { createBackup, generateKodeInvoiceUnique, getClientTimeConfig } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { claimIdempotency, logDuplicateAttempt, releaseGuard, respondWithGuard } from '@/lib/request-guard';
import { ValidationError, readDateValue, readEnumValue, readOptionalText, readPositiveAmount, readRequiredText } from '@/lib/request-validation';
import { requirePermission } from '@/lib/policy-guard';
import { postJournal, ENTRY_TYPES, SOURCE_TABLES } from '@/lib/ledger';

// GET - Ambil semua pengeluaran
export async function GET(request) {
  try {
    // Gate izin modul pengeluaran (aksi view)
    const denied = await requirePermission(request, 'pengeluaran', 'view');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const tahun = searchParams.get('tahun');
    const kategori = searchParams.get('kategori');
    const page = parseInt(searchParams.get('page')) || 1;
    const limit = parseInt(searchParams.get('limit')) || 50;
    const offset = (page - 1) * limit;

    const where = {};

    if (tahun) {
      const startDate = new Date(tahun, 0, 1);
      const endDate = new Date(tahun, 11, 31);
      where.tgl_keluar = { [Op.between]: [startDate, endDate] };
    }

    if (kategori) {
      where.kategori = kategori;
    }

    const { count, rows } = await Pengeluaran.findAndCountAll({
      where,
      include: [
        { model: Admin, as: 'admin', attributes: ['nama_lengkap'] },
      ],
      order: [['tgl_keluar', 'DESC']],
      limit,
      offset,
    });

    // Hitung total pengeluaran
    const total = await Pengeluaran.sum('nominal', { where });

    return NextResponse.json({
      success: true,
      data: rows,
      total_pengeluaran: total || 0,
      pagination: {
        total: count,
        halaman: page,
        limit,
        totalHalaman: Math.ceil(count / limit),
      },
    });
  } catch (error) {
    console.error('Get pengeluaran error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// POST - Tambah pengeluaran
export async function POST(request) {
  let t;
  let guard;
  let pengeluaran;

  try {
    // Gate izin modul pengeluaran (401/403 bila tidak berhak)
    const denied = await requirePermission(request, 'pengeluaran', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const body = await request.json();

    const { judul, nominal, catatan, tgl_keluar, kategori, pin } = body;
    const judulText = readRequiredText(judul, 'Judul', { max: 150 });
    const nominalValue = readPositiveAmount(nominal, 'Nominal');
    // Ledger kas hanya menerima rupiah bulat positif (readPositiveAmount lama
    // masih memperbolehkan 0/desimal — postJournal akan menolak nilai itu)
    if (!Number.isInteger(nominalValue) || nominalValue <= 0) {
      throw new ValidationError('Nominal harus bilangan bulat positif (rupiah)');
    }
    const kategoriValue = readEnumValue(kategori, 'Kategori', ['Gaji', 'Listrik', 'Sarana', 'Pembangunan', 'ATK', 'Lainnya'], 'Lainnya');
    const catatanText = readOptionalText(catatan, { max: 500 });
    const tanggalKeluar = readDateValue(tgl_keluar, 'Tanggal keluar', new Date());

    // PIN diverifikasi SEBELUM klaim idempotency supaya kegagalan PIN
    // (403/404) tidak meninggalkan record idempotency tertinggal
    // berstatus PROCESSING sampai TTL habis (replay dengan key sama akan
    // salah ditolak 409 "masih diproses").
    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    const guardResult = await claimIdempotency({
      request,
      route: '/api/pengeluaran',
      actorScope: 'admin',
      actorId: auth.user.id,
      ttlMs: 15 * 60 * 1000,
      payload: {
        judul: judulText,
        kategori: kategoriValue,
        nominal: nominalValue,
        catatan: catatanText,
        tgl_keluar: tanggalKeluar.toISOString(),
      },
    });
    if (!guardResult.success) {
      return guardResult.response;
    }
    guard = guardResult.guard;

    // Kunci duplikat memakai tanggal ekonomi (tgl_keluar) supaya input
    // massal data historis yang berulang (mis. "Listrik" tiap bulan tahun
    // lalu) tidak salah ditolak — hanya transaksi serupa di tanggal yang
    // SAMA dalam 10 menit yang dianggap duplikat.
    const recentDuplicate = await Pengeluaran.findOne({
      where: {
        judul: judulText,
        kategori: kategoriValue,
        nominal: nominalValue,
        tgl_keluar: tanggalKeluar,
        created_at: { [Op.gte]: new Date(Date.now() - 10 * 60 * 1000) },
      },
      order: [['id', 'DESC']],
    });
    if (recentDuplicate) {
      await logDuplicateAttempt('Pengeluaran duplikat ditolak', {
        admin_id: auth.user.id,
        recent_code: recentDuplicate.kode_pengeluaran,
        judul: judulText,
        nominal: nominalValue,
      });
      return respondWithGuard(guard, { success: false, pesan: 'Pengeluaran serupa baru saja dicatat. Periksa riwayat sebelum mencoba lagi.' }, 409);
    }

    t = await sequelize.transaction();

    // Kode pengeluaran tahan-tabrakan antar-lambda (cek DB dalam transaksi t).
    const kodePengeluaran = await generateKodeInvoiceUnique(
      'OUT',
      getClientTimeConfig(request),
      (k) => Pengeluaran.findOne({ where: { kode_pengeluaran: k }, transaction: t, attributes: ['id'] })
    );

    pengeluaran = await Pengeluaran.create({
      kode_pengeluaran: kodePengeluaran,
      judul: judulText,
      nominal: nominalValue,
      catatan: catatanText,
      tgl_keluar: tanggalKeluar,
      admin_id: auth.user.id,
      kategori: kategoriValue,
    }, { transaction: t });

    // Catat ke ledger kas (jenis 'Keluar') — penulisan jurnal dipusatkan di
    // postJournal agar saldo berjalan di-lock & konsisten.
    // Tanggal ekonomi = tanggal keluar yang diinput user.
    await postJournal(t, {
      sourceTable: SOURCE_TABLES.PENGGELUARAN,
      sourceId: pengeluaran.id,
      entryType: ENTRY_TYPES.ORIGINAL,
      jenis: 'Keluar',
      nominal: nominalValue,
      tglEkonomi: tanggalKeluar,
      keterangan: judulText,
      adminId: auth.user.id,
    });

    await t.commit();

    // Backup (try/catch sendiri — jangan sampai kegagalan backup
    // menggagalkan request padahal transaksi sudah commit)
    try {
      await createBackup('Tambah Pengeluaran', 'pengeluaran', null, pengeluaran.toJSON(), auth.user.id);
    } catch (backupErr) {
      console.error('[PENGELUARAN] Gagal membuat backup:', backupErr);
    }

    // Audit log
    try {
      await Log.create({
        level: 'INFO',
        context: 'PENGELUARAN',
        message: `[${auth.user.username}] Catat pengeluaran: ${judulText}`,
        detail: JSON.stringify({ judul: judulText, nominal: nominalValue, kategori: kategoriValue, catatan: catatanText }),
      });
    } catch (_) {}

    // Kirim salinan email ke Pimpinan TPQ & Bendahara
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      if (emailTujuan && emailTujuan.length > 0) {
        await kirimEmailAksiAdmin({
          aksi: 'Pengeluaran Baru',
          deskripsi: `Pengeluaran: ${judulText}`,
          detail: `<table style="width:100%;border-collapse:collapse;margin-top:10px;">
            <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Judul</strong></td><td style="padding:5px;border:1px solid #ddd;">${judulText}</td></tr>
            <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Kategori</strong></td><td style="padding:5px;border:1px solid #ddd;">${kategoriValue}</td></tr>
            <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Nominal</strong></td><td style="padding:5px;border:1px solid #ddd;">Rp ${nominalValue.toLocaleString('id-ID')}</td></tr>
          </table>`,
          adminNama: auth.user.nama_lengkap,
          adminJabatan: auth.user.jabatan,
          emailTujuan,
        });
      }
    } catch (emailErr) {
      console.error('[PENGELUARAN] Gagal kirim email salinan:', emailErr);
      // Don't fail the request if email fails
    }

    return respondWithGuard(guard, {
      success: true,
      pesan: 'Pengeluaran berhasil dicatat',
      data: pengeluaran,
    }, 201);
  } catch (error) {
    console.error('[PENGELUARAN] Error occurred:', error);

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

    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
