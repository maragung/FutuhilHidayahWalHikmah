import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { PembayaranSPP, Santri, Admin, Pengaturan, Log } from '@/lib/models';
import sequelize from '@/lib/db';
import { Op } from 'sequelize';
import { createBackup, generateKodeInvoiceUnique, getClientTimeConfig, resolveSppTransactionDate } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { claimIdempotency, logDuplicateAttempt, releaseGuard, respondWithGuard } from '@/lib/request-guard';
import { ValidationError, ensureArray, readEnumValue, readOptionalText, readPositiveInteger } from '@/lib/request-validation';
import { requirePermission } from '@/lib/policy-guard';
import { postJournal, adjustSource, reverseAllForSource, ENTRY_TYPES, SOURCE_TABLES } from '@/lib/ledger';

async function verifyAdminPin(adminId, pin) {
  const admin = await Admin.findByPk(adminId);
  if (!admin) {
    return { success: false, status: 404, pesan: 'Admin tidak ditemukan' };
  }
  if (!pin) {
    return { success: false, status: 400, pesan: 'PIN wajib diisi' };
  }

  const pinValid = await admin.validPin(pin);
  if (!pinValid) {
    return { success: false, status: 403, pesan: 'PIN tidak valid' };
  }

  return { success: true, admin };
}

// GET - Ambil semua pembayaran
export async function GET(request) {
  try {
    // Gate izin modul bayar_spp (aksi view)
    const denied = await requirePermission(request, 'bayar_spp', 'view');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const tahun = searchParams.get('tahun') || new Date().getFullYear();
    const bulan = searchParams.get('bulan');
    const santri_id = searchParams.get('santri_id');
    const page = parseInt(searchParams.get('page')) || 1;
    const limit = parseInt(searchParams.get('limit')) || 50;
    const offset = (page - 1) * limit;

    const where = { tahun_spp: tahun };

    if (bulan) {
      where.bulan_spp = bulan;
    }

    if (santri_id) {
      where.santri_id = santri_id;
    }

    const { count, rows } = await PembayaranSPP.findAndCountAll({
      where,
      include: [
        { model: Santri, as: 'santri', attributes: ['nik', 'nama_lengkap', 'jilid', 'tgl_mendaftar', 'status_aktif', 'tgl_nonaktif', 'nama_wali', 'no_telp_wali'] },
        { model: Admin, as: 'admin', attributes: ['nama_lengkap'] },
      ],
      order: [['tgl_bayar', 'DESC']],
      limit,
      offset,
    });

    return NextResponse.json({
      success: true,
      data: rows,
      pagination: {
        total: count,
        halaman: page,
        limit,
        totalHalaman: Math.ceil(count / limit),
      },
    });
  } catch (error) {
    console.error('Get pembayaran error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// POST - Tambah pembayaran baru (multi bulan)
export async function POST(request) {
  let t;
  let guard;

  try {
    // Gate izin modul bayar_spp (aksi write)
    const denied = await requirePermission(request, 'bayar_spp', 'write');
    if (denied) return denied;


    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      santri_id,
      bulan_list,
      tahun_spp,
      nominal_per_bulan,
      status_bayar,
      metode_bayar,
      keterangan,
      pin,
      abaikan_aturan_nominal
    } = body;
    const santriId = readPositiveInteger(santri_id, 'Santri');
    const tahunInt = readPositiveInteger(tahun_spp, 'Tahun SPP');
    const bulanList = [...new Set(
      ensureArray(bulan_list, 'Bulan pembayaran')
        .map((bulan) => Number.parseInt(bulan, 10))
        .filter((bulan) => Number.isInteger(bulan) && bulan >= 1 && bulan <= 12)
    )].sort((a, b) => a - b);
    const metodeBayar = readEnumValue(metode_bayar, 'Metode bayar', ['Tunai', 'Transfer', 'Belum Lunas'], 'Tunai');
    const statusBayar = readEnumValue(status_bayar, 'Status bayar', ['lunas', 'belum_lunas'], 'lunas');
    const keteranganText = readOptionalText(keterangan, { max: 500 });

    if (tahunInt < 2000 || tahunInt > 2100) {
      throw new ValidationError('Tahun SPP tidak valid');
    }
    if (bulanList.length === 0) {
      throw new ValidationError('Bulan pembayaran tidak valid');
    }

    const guardResult = await claimIdempotency({
      request,
      route: '/api/pembayaran',
      actorScope: 'admin',
      actorId: auth.user.id,
      ttlMs: 15 * 60 * 1000,
      payload: {
        santri_id: santriId,
        bulan_list: bulanList,
        tahun_spp: tahunInt,
        nominal_per_bulan,
        metode_bayar: metodeBayar,
        keterangan: keteranganText,
        abaikan_aturan_nominal: Boolean(abaikan_aturan_nominal),
      },
    });
    if (!guardResult.success) {
      return guardResult.response;
    }
    guard = guardResult.guard;

    const pinCheck = await verifyAdminPin(auth.user.id, pin);
    if (!pinCheck.success) {
      return respondWithGuard(guard, { success: false, pesan: pinCheck.pesan }, pinCheck.status);
    }

    const santri = await Santri.findByPk(santriId);
    if (!santri) {
      return respondWithGuard(guard, { success: false, pesan: 'Santri tidak ditemukan' }, 404);
    }

    const tglDaftar = new Date(santri.tgl_mendaftar);
    const tahunDaftar = tglDaftar.getFullYear();
    const bulanDaftar = tglDaftar.getMonth() + 1;

    let bulanAwalWajib = 1;
    if (tahunInt < tahunDaftar) {
      return respondWithGuard(guard, { success: false, pesan: 'Tahun pembayaran sebelum santri terdaftar' }, 400);
    }
    if (tahunInt === tahunDaftar) {
      bulanAwalWajib = bulanDaftar;
    }

    let bulanAkhirWajib = 12;
    if (santri.tgl_nonaktif) {
      const tglNonaktif = new Date(santri.tgl_nonaktif);
      if (tglNonaktif.getFullYear() < tahunInt) {
        return respondWithGuard(guard, { success: false, pesan: 'Santri sudah nonaktif pada tahun tersebut' }, 400);
      }
      if (tglNonaktif.getFullYear() === tahunInt) {
        bulanAkhirWajib = Math.min(bulanAkhirWajib, tglNonaktif.getMonth());
      }
    }

    if (bulanAkhirWajib < bulanAwalWajib) {
      return respondWithGuard(guard, { success: false, pesan: 'Tidak ada kewajiban SPP pada periode ini' }, 400);
    }

    // Cek bulan yang sudah dibayar
    const existingPayments = await PembayaranSPP.findAll({
      where: {
        santri_id: santriId,
        tahun_spp: tahunInt,
        bulan_spp: { [Op.between]: [bulanAwalWajib, bulanAkhirWajib] },
      },
    });

    const paidSet = new Set(existingPayments.map((p) => p.bulan_spp));

    const paidInRequest = bulanList.filter((b) => paidSet.has(b));
    if (paidInRequest.length > 0) {
      await logDuplicateAttempt('Duplikasi pembayaran SPP ditolak', {
        admin_id: auth.user.id,
        santri_id: santriId,
        tahun_spp: tahunInt,
        bulan: paidInRequest,
      });
      return respondWithGuard(guard, { success: false, pesan: `Bulan ${paidInRequest.join(', ')} sudah dibayar` }, 409);
    }

    const bulanTidakWajib = bulanList.filter((b) => b < bulanAwalWajib || b > bulanAkhirWajib);
    // Izinkan bulan nonaktif jika admin menginput nominal manual (abaikan_aturan_nominal)
    if (bulanTidakWajib.length > 0 && !abaikan_aturan_nominal) {
      return respondWithGuard(guard, { success: false, pesan: `Bulan ${bulanTidakWajib.join(', ')} tidak termasuk masa wajib bayar` }, 400);
    }

    // Untuk bulan wajib (dalam range), enforce sequential payment
    const bulanWajibInRequest = bulanList.filter((b) => b >= bulanAwalWajib && b <= bulanAkhirWajib);

    if (bulanWajibInRequest.length > 0) {
      // Ada bulan wajib - cek urutan dari bulan pertama belum bayar
      let bulanPertamaBelumBayar = null;
      for (let b = bulanAwalWajib; b <= bulanAkhirWajib; b++) {
        if (!paidSet.has(b)) {
          bulanPertamaBelumBayar = b;
          break;
        }
      }

      if (!bulanPertamaBelumBayar && bulanWajibInRequest.length > 0) {
        return respondWithGuard(guard, { success: false, pesan: 'Semua bulan wajib sudah lunas' }, 400);
      }

      if (bulanPertamaBelumBayar && bulanWajibInRequest.length > 0) {
        const expectedWajib = [];
        for (let i = 0; i < bulanWajibInRequest.length; i++) {
          expectedWajib.push(bulanPertamaBelumBayar + i);
        }
        if (expectedWajib[expectedWajib.length - 1] > bulanAkhirWajib || bulanWajibInRequest.some((b, i) => b !== expectedWajib[i])) {
          return respondWithGuard(guard, { success: false, pesan: `Bulan wajib tidak boleh melompati bulan. Harus berurutan dari bulan ${bulanPertamaBelumBayar}.` }, 400);
        }
      }
    }

    // Aturan nominal keluarga + subsidi:
    // - non subsidi default dari pengaturan
    // - subsidi dari pengaturan jika centang subsidi atau keluarga >=2 anak aktif
    const nominalNonSubsidi = parseInt(await Pengaturan.getNilai('nominal_spp_non_subsidi', '40000'), 10) || 40000;
    const nominalSubsidi = parseInt(await Pengaturan.getNilai('nominal_spp_subsidi', '30000'), 10) || 30000;

    let dapatSubsidi = Boolean(santri.is_subsidi);
    if (!dapatSubsidi && santri.nama_wali && santri.no_telp_wali) {
      const jumlahAnakKeluarga = await Santri.count({
        where: {
          nama_wali: santri.nama_wali,
          no_telp_wali: santri.no_telp_wali,
          status_aktif: true,
        },
      });
      if (jumlahAnakKeluarga >= 2) {
        dapatSubsidi = true;
      }
    }

    const nominalAturan = dapatSubsidi ? nominalSubsidi : nominalNonSubsidi;

    let nominalPerBulan = nominalAturan;
    if (Boolean(abaikan_aturan_nominal)) {
      if (!['Pimpinan TPQ', 'Bendahara', 'Sekretaris'].includes(auth.user.jabatan)) {
        return respondWithGuard(guard, { success: false, pesan: 'Tidak memiliki akses untuk abaikan aturan nominal' }, 403);
      }
      const manualNominal = parseInt(nominal_per_bulan, 10);
      if (!Number.isInteger(manualNominal) || manualNominal < 0) {
        return respondWithGuard(guard, { success: false, pesan: 'Nominal manual tidak valid' }, 400);
      }
      nominalPerBulan = manualNominal;
    }

    // Nominal yang akan masuk kas harus rupiah bulat positif
    // (postJournal menolak 0/desimal — beri 400 yang jelas, bukan 500)
    const akanMasukKas = statusBayar === 'lunas' && metodeBayar !== 'Belum Lunas';
    if (akanMasukKas && (!Number.isInteger(nominalPerBulan) || nominalPerBulan <= 0)) {
      return respondWithGuard(guard, { success: false, pesan: 'Nominal pembayaran tidak valid (harus bilangan bulat positif)' }, 400);
    }

    t = await sequelize.transaction();

    const pembayaranList = [];

    const timeConfig = getClientTimeConfig(request);

    for (const bulan of bulanList) {
      // Kode invoice tahan-tabrakan antar-lambda: cek DB (dalam transaksi t)
      // lalu tambah suffix acak bila kode dasar sudah terpakai.
      const kodeInvoice = await generateKodeInvoiceUnique(
        'SPP',
        timeConfig,
        (k) => PembayaranSPP.findOne({ where: { kode_invoice: k }, transaction: t, attributes: ['id'] })
      );
      const tanggalTransaksi = resolveSppTransactionDate(tahunInt, bulan);

      const pembayaran = await PembayaranSPP.create({
        kode_invoice: kodeInvoice,
        santri_id: santriId,
        admin_id: auth.user.id,
        tgl_bayar: tanggalTransaksi,
        bulan_spp: bulan,
        tahun_spp: tahunInt,
        nominal: nominalPerBulan,
        status_bayar: statusBayar,
        metode_bayar: metodeBayar,
        keterangan: keteranganText,
      }, { transaction: t });

      pembayaranList.push(pembayaran);

      // Catat ke ledger kas HANYA bila benar-benar masuk kas
      // (lunas && metode bukan 'Belum Lunas'); tanggal ekonomi = tgl_bayar.
      if (akanMasukKas) {
        await postJournal(t, {
          sourceTable: SOURCE_TABLES.PEMBAYARAN_SPP,
          sourceId: pembayaran.id,
          entryType: ENTRY_TYPES.ORIGINAL,
          jenis: 'Masuk',
          nominal: nominalPerBulan,
          tglEkonomi: tanggalTransaksi,
          keterangan: `SPP ${santri.nama_lengkap} - Bulan ${bulan}/${tahunInt}`,
          adminId: auth.user.id,
        });
      }
    }

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Tambah Pembayaran SPP', 'pembayaran_spp', null, pembayaranList, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }

    // Audit log
    try {
      await Log.create({
        level: 'INFO',
        context: 'PEMBAYARAN_SPP',
        message: `[${auth.user.username}] Tambah pembayaran SPP ${bulanList.length} bulan untuk santri ${santri.nik}`,
        detail: JSON.stringify({ santri_id: santriId, bulan: bulanList, tahun: tahunInt, nominal: nominalPerBulan, metode: metodeBayar }),
      });
    } catch (_) {}

    // Kirim salinan email ke Pimpinan TPQ & Bendahara
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Pembayaran SPP',
        deskripsi: `Pembayaran SPP ${bulanList.length} bulan untuk ${santri.nama_lengkap}`,
        detail: `<table style="width:100%;border-collapse:collapse;margin-top:10px;">
          <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Santri</strong></td><td style="padding:5px;border:1px solid #ddd;">${santri.nama_lengkap} (${santri.nik})</td></tr>
          <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Bulan</strong></td><td style="padding:5px;border:1px solid #ddd;">${bulanList.join(', ')}/${tahunInt}</td></tr>
          <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Nominal/Bulan</strong></td><td style="padding:5px;border:1px solid #ddd;">Rp ${nominalPerBulan.toLocaleString('id-ID')}${Boolean(abaikan_aturan_nominal) ? ' (manual)' : ''}</td></tr>
          <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Total</strong></td><td style="padding:5px;border:1px solid #ddd;">Rp ${(bulanList.length * nominalPerBulan).toLocaleString('id-ID')}</td></tr>
          <tr><td style="padding:5px;border:1px solid #ddd;"><strong>Metode</strong></td><td style="padding:5px;border:1px solid #ddd;">${metodeBayar}</td></tr>
        </table>`,
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return respondWithGuard(guard, {
      success: true,
      pesan: `Pembayaran ${bulanList.length} bulan berhasil dicatat`,
      data: pembayaranList,
      nominal_per_bulan: nominalPerBulan,
    }, 201);
  } catch (error) {
    if (t) { try { await t.rollback(); } catch (_) {} }
    if (error instanceof ValidationError) {
      return guard
        ? respondWithGuard(guard, { success: false, pesan: error.message }, 400)
        : NextResponse.json({ success: false, pesan: error.message }, { status: 400 });
    }
    if (error?.name === 'SequelizeUniqueConstraintError') {
      await logDuplicateAttempt('Duplikasi pembayaran SPP tertahan oleh unique constraint', {
        route: '/api/pembayaran',
        admin_id: guard?.actorId || null,
      });
      return guard
        ? respondWithGuard(guard, { success: false, pesan: 'Pembayaran untuk bulan tersebut sudah tercatat' }, 409)
        : NextResponse.json({ success: false, pesan: 'Pembayaran untuk bulan tersebut sudah tercatat' }, { status: 409 });
    }
    await releaseGuard(guard);
    console.error('Create pembayaran error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// DELETE - Batalkan pembayaran SPP (batch)
export async function DELETE(request) {
  let t;

  try {
    // Gate izin modul bayar_spp (aksi delete)
    const denied = await requirePermission(request, 'bayar_spp', 'delete');
    if (denied) return denied;


    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const ids = [...new Set(ensureArray(body?.ids, 'Daftar pembayaran').map((id) => Number.parseInt(id, 10)))].filter(
      (id) => Number.isInteger(id) && id > 0
    );

    if (ids.length === 0) {
      throw new ValidationError('Daftar pembayaran tidak valid');
    }

    const pinCheck = await verifyAdminPin(auth.user.id, body?.pin);
    if (!pinCheck.success) {
      return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });
    }

    t = await sequelize.transaction();

    const pembayaranList = await PembayaranSPP.findAll({
      where: { id: { [Op.in]: ids } },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    const foundIds = new Set(pembayaranList.map((p) => Number(p.id)));
    const missingIds = ids.filter((id) => !foundIds.has(id));

    if (pembayaranList.length === 0) {
      await t.rollback();
      return NextResponse.json(
        { success: false, pesan: 'Data pembayaran tidak ditemukan' },
        { status: 404 }
      );
    }

    const orderedPayments = pembayaranList.sort((a, b) => {
      const aTime = new Date(a.tgl_bayar).getTime();
      const bTime = new Date(b.tgl_bayar).getTime();
      if (aTime !== bTime) return aTime - bTime;
      return Number(a.id) - Number(b.id);
    });

    const dataSebelum = orderedPayments.map((p) => p.toJSON());

    for (const pembayaran of orderedPayments) {
      // Balikkan semua entri kas untuk sumber ini (ORIGINAL + ADJUSTMENT).
      // Pembayaran belum_lunas yang tidak pernah masuk kas otomatis
      // tidak menghasilkan entri reversal apa pun.
      await reverseAllForSource(t, {
        sourceTable: SOURCE_TABLES.PEMBAYARAN_SPP,
        sourceId: pembayaran.id,
        keterangan: `Pembatalan pembayaran ${pembayaran.kode_invoice}`,
        adminId: auth.user.id,
      });

      await pembayaran.destroy({ transaction: t });
    }

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Hapus Pembayaran SPP (Batch)', 'pembayaran_spp', dataSebelum, null, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }

    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Hapus Pembayaran SPP (Batch)',
        deskripsi: `${orderedPayments.length} pembayaran SPP dibatalkan`,
        detail: orderedPayments.map((p) => p.kode_invoice).join(', '),
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({
      success: true,
      pesan: missingIds.length > 0
        ? `${orderedPayments.length} pembayaran berhasil dibatalkan (${missingIds.length} data sudah tidak tersedia)`
        : `${orderedPayments.length} pembayaran berhasil dibatalkan`,
      data: {
        deleted_count: orderedPayments.length,
        deleted_ids: orderedPayments.map((p) => p.id),
        missing_ids: missingIds,
      },
    });
  } catch (error) {
    if (t) {
      try {
        await t.rollback();
      } catch (_) {}
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ success: false, pesan: error.message }, { status: 400 });
    }
    console.error('Batch delete pembayaran error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// PUT - Update nominal pembayaran (untuk pembayaran belum lunas)
export async function PUT(request) {
  let t;

  try {
    // Gate izin modul bayar_spp (aksi write)
    const denied = await requirePermission(request, 'bayar_spp', 'write');
    if (denied) return denied;


    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { id, nominal, status_bayar, metode_bayar, pin } = body;

    const pembayaranId = readPositiveInteger(id, 'ID Pembayaran');

    const pinCheck = await verifyAdminPin(auth.user.id, pin);
    if (!pinCheck.success) {
      return NextResponse.json({ success: false, pesan: pinCheck.pesan }, { status: pinCheck.status });
    }

    t = await sequelize.transaction();

    // Ambil & kunci baris pembayaran di dalam transaksi
    const pembayaran = await PembayaranSPP.findByPk(pembayaranId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!pembayaran) {
      await t.rollback();
      return NextResponse.json({ success: false, pesan: 'Pembayaran tidak ditemukan' }, { status: 404 });
    }

    // Nilai lama untuk menghitung delta kas
    const oldNominal = parseFloat(pembayaran.nominal);
    const oldStatus = pembayaran.status_bayar;
    const oldMetode = pembayaran.metode_bayar;

    let newNominal = oldNominal;
    let newStatus = oldStatus;
    let newMetode = oldMetode;

    if (nominal !== undefined) {
      newNominal = parseFloat(nominal);
      // Harus rupiah bulat positif (ledger menolak 0/desimal)
      if (!Number.isFinite(newNominal) || !Number.isInteger(newNominal) || newNominal <= 0) {
        await t.rollback();
        return NextResponse.json({ success: false, pesan: 'Nominal tidak valid (harus bilangan bulat positif)' }, { status: 400 });
      }
      pembayaran.nominal = newNominal;
    }

    if (status_bayar !== undefined) {
      newStatus = status_bayar;
      if (!['lunas', 'belum_lunas'].includes(newStatus)) {
        await t.rollback();
        return NextResponse.json({ success: false, pesan: 'Status bayar tidak valid' }, { status: 400 });
      }
      pembayaran.status_bayar = newStatus;
    }

    if (metode_bayar !== undefined) {
      newMetode = metode_bayar;
      if (!['Tunai', 'Transfer', 'Belum Lunas'].includes(newMetode)) {
        await t.rollback();
        return NextResponse.json({ success: false, pesan: 'Metode bayar tidak valid' }, { status: 400 });
      }
      pembayaran.metode_bayar = newMetode;
    }

    await pembayaran.save({ transaction: t });

    // ── Penyesuaian ledger: SATU rumus delta (menggantikan dua blok if lama
    //    yang saling tumpang tindih dan bisa double-count) ──
    //    delta = (akan masuk kas ? nominal baru : 0) − (sudah masuk kas ? nominal lama : 0)
    //    Menangani: parsial→lunas, lunas→belum_lunas (delta negatif → Keluar),
    //    dan ubah nominal pada pembayaran yang sudah masuk kas.
    const sudahMasukKas = oldStatus === 'lunas' && oldMetode !== 'Belum Lunas';
    const akanMasukKas = newStatus === 'lunas' && newMetode !== 'Belum Lunas';
    const delta = (akanMasukKas ? newNominal : 0) - (sudahMasukKas ? oldNominal : 0);
    if (delta !== 0) {
      await adjustSource(t, {
        sourceTable: SOURCE_TABLES.PEMBAYARAN_SPP,
        sourceId: pembayaran.id,
        delta,
        tglEkonomi: pembayaran.tgl_bayar || new Date(),
        keterangan: `Penyesuaian SPP ${pembayaran.kode_invoice}`,
        adminId: auth.user.id,
      });
    }

    await t.commit();

    // Backup (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup('Update Pembayaran SPP', 'pembayaran_spp', pembayaran.id, pembayaran, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }

    try {
      await Log.create({
        level: 'INFO',
        context: 'PEMBAYARAN_SPP_UPDATE',
        message: `[${auth.user.username}] Update pembayaran SPP ID ${pembayaranId}`,
        detail: JSON.stringify({
          pembayaran_id: pembayaranId,
          nominal_baru: newNominal,
          status_bayar_baru: newStatus,
          admin_id: auth.user.id
        }),
      });
    } catch (_) {}

    return NextResponse.json({
      success: true,
      pesan: 'Pembayaran berhasil diupdate',
      data: pembayaran,
    });

  } catch (error) {
    if (t) { try { await t.rollback(); } catch (_) {} }
    if (error instanceof ValidationError) {
      return NextResponse.json({ success: false, pesan: error.message }, { status: 400 });
    }
    console.error('Update pembayaran error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
