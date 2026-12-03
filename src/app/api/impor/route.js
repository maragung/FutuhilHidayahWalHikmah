import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Santri, PembayaranSPP, InfakSedekah, Pengeluaran, Admin, Log } from '@/lib/models';
import sequelize from '@/lib/db';
import { Op } from 'sequelize';
import { createBackup, generateKodeInvoiceUnique, getClientTimeConfig, resolveSppTransactionDate } from '@/lib/utils';
import { claimIdempotency, releaseGuard, respondWithGuard } from '@/lib/request-guard';
import { ValidationError, isValidEmail } from '@/lib/request-validation';
import { requirePermission } from '@/lib/policy-guard';
import { postJournal, ENTRY_TYPES, SOURCE_TABLES } from '@/lib/ledger';
import { parseCsv, hashString } from '@/lib/csv-parse';

// ============================================================
// Impor Data Historis via CSV (santri / SPP / infak / pengeluaran)
//
// Untuk TPQ yang sudah lama berdiri dan berpindah ke sistem ini.
// Alur: unggah/tempel CSV → "Periksa Data (Dry Run)" → perbaiki
// error → "Jalankan Impor" (dengan PIN).
//
// KEPUTUSAN PENTING (terdokumentasi):
//  1. DRY-RUN vs COMMIT tidak bertabrakan di guard idempotency:
//     `dry_run` ikut payload, jadi key sama + payload beda = konflik.
//  2. SEMUA-ATAU-TIDAK-SAMA-SEKALI: bila di hasil pratinjau ada
//     satu saja baris error, commit menolak menulis APA PUN (400).
//     Seluruh batch ditulis dalam SATU transaksi sequelize.
//  3. Impor SPP SELALU membuat baris status_bayar 'lunas' — kolom
//     status tidak didukung (migrasi data lama yang sudah dibayar).
//  4. Aturan bulan-berurutan (sequential payment) pada POST normal
//     SENGAJA TIDAK diberlakukan untuk impor — ini alat migrasi:
//     data lama boleh bolong-bolong (mis. santri terlambat bayar
//     bulan tertentu). Duplikat tetap ditangani: pembayaran yang
//     sudah ada di DB → 'dilewati' (BUKAN error, supaya berkas yang
//     sama bisa diimpor ulang dengan aman), sedangkan duplikat di
//     dalam berkas yang akan ditulis ganda → error (melindungi
//     unique constraint (santri_id, tahun_spp, bulan_spp) dan
//     memaksa berkas sumber dibersihkan dulu).
//  5. TANPA EMAIL notifikasi sama sekali untuk impor — satu impor
//     bisa berisi ratusan baris; email per baris = spam. Jejak audit
//     tetap ada lewat SATU baris Log + SATU baris Backup untuk
//     seluruh batch.
//  6. Tanggal lampau otomatis masuk periode laporan yang benar:
//     setiap baris memakai tanggal ekonomi (tgl_terima / tgl_keluar /
//     tanggal transaksi SPP ter-resolve), bukan waktu pencatatan.
// ============================================================

const JENIS_IMPOR = ['santri', 'spp', 'infak', 'pengeluaran'];

// Label kapital untuk aksi backup
const LABEL_JENIS = {
  santri: 'Santri',
  spp: 'SPP',
  infak: 'Infak',
  pengeluaran: 'Pengeluaran',
};

// Nama tabel sumber per jenis (untuk createBackup)
const TABEL_JENIS = {
  santri: 'santri',
  spp: 'pembayaran_spp',
  infak: 'infak_sedekah',
  pengeluaran: 'pengeluaran',
};

const MAKS_CSV = 2000000; // ±2 MB teks CSV
const MAKS_BARIS = 1000; // baris data per sekali impor

const JENIS_KELAMIN_OPTIONS = ['Laki-laki', 'Perempuan'];
const KATEGORI_PENGELUARAN = ['Gaji', 'Listrik', 'Sarana', 'Pembangunan', 'ATK', 'Lainnya'];
const METODE_SPP = ['Tunai', 'Transfer'];

const PESAN_DUPLIKAT_BERKAS = 'Baris duplikat di dalam berkas';

// ── Helper kecil ──────────────────────────────────────────────

function gagal(baris, pesan) {
  return { baris, ok: false, pesan };
}

// Ambil nilai kolom (header sudah dinormalisasi jadi snake_case)
function ambil(row, kolom) {
  const nilai = row?.data?.[kolom];
  if (nilai === undefined || nilai === null) return '';
  return String(nilai).trim();
}

/**
 * Parse nominal rupiah fleksibel: '150000', '150.000', '150,000',
 * 'Rp 150.000', '150.000,00' (desimal nol di belakang boleh).
 * Titik/koma dianggap pemisah ribuan; bagian desimal (bila ada)
 * wajib nol semua. Hasil harus bilangan bulat positif.
 *
 * @returns {number|null} nominal rupiah bulat > 0, atau null bila tidak valid
 */
function parseNominal(nilai) {
  const mentah = String(nilai === undefined || nilai === null ? '' : nilai).trim();
  if (!mentah) return null;

  // Buang 'rp' (huruf besar/kecil) dan semua spasi (termasuk non-breaking)
  const bersih = mentah.replace(/rp/gi, '').replace(/\s+/g, '');
  if (!bersih || !/^[0-9.,]+$/.test(bersih)) return null;

  const posisiSepTerakhir = Math.max(bersih.lastIndexOf('.'), bersih.lastIndexOf(','));

  let intPart = bersih;
  let decPart = '';

  if (posisiSepTerakhir !== -1) {
    const setelah = bersih.slice(posisiSepTerakhir + 1);
    const masihAdaSep = setelah.includes('.') || setelah.includes(',');
    // Pemisah terakhir dianggap DESIMAL hanya bila di belakangnya ada
    // 1-2 digit tanpa pemisah lain ('150.000,00' / '150.00').
    // Panjang 3+ digit ('000' pada '150.000') = pemisah ribuan.
    if (!masihAdaSep && setelah.length > 0 && setelah.length <= 2) {
      decPart = setelah;
      intPart = bersih.slice(0, posisiSepTerakhir);
    }
  }

  intPart = intPart.replace(/[.,]/g, '');
  if (!/^\d+$/.test(intPart)) return null;
  if (decPart !== '') {
    if (!/^\d+$/.test(decPart)) return null;
    // Desimal harus nol semua ('150.000,00' boleh, '150.000,50' tidak)
    if (decPart.replace(/0/g, '') !== '') return null;
  }

  const hasil = Number.parseInt(intPart, 10);
  if (!Number.isInteger(hasil) || hasil <= 0) return null;
  return hasil;
}

// Validasi 'YYYY-MM-DD' sebagai tanggal NYATA (round-trip menangkap
// '2024-02-30' dsb.) → kembalikan string ternormalisasi, atau null.
function validasiTanggal(nilai) {
  const s = String(nilai === undefined || nilai === null ? '' : nilai).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (
    d.getFullYear() !== Number(m[1]) ||
    d.getMonth() !== Number(m[2]) - 1 ||
    d.getDate() !== Number(m[3])
  ) {
    return null;
  }
  return s;
}

// 'YYYY-MM-DD' → Date di TENGAH HARI lokal (konvensi yang sama dengan
// resolveSppTransactionDate) supaya tanggal ekonomi tidak bergeser hari
// karena zona waktu.
function parseTanggalLokal(nilai) {
  const s = validasiTanggal(nilai);
  if (!s) return null;
  const [tahun, bulan, hari] = s.split('-').map((x) => Number(x));
  return new Date(tahun, bulan - 1, hari, 12, 0, 0, 0);
}

// Date → 'YYYY-MM-DD' (pakai komponen tanggal lokal)
function formatTanggalLokal(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 'true'/'false'/'1'/'0' (case-insensitive) → boolean; kosong → fallback;
// nilai lain → undefined (tidak valid)
function parseBoolean(nilai, fallback) {
  const s = String(nilai === undefined || nilai === null ? '' : nilai).trim().toLowerCase();
  if (s === '') return fallback;
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  return undefined;
}

// ── Fase 1: validasi struktur murni per baris (tanpa DB) ─────

function validasiStrukturSantri(row) {
  const baris = row.baris;
  const nik = ambil(row, 'nik');
  if (!nik) return gagal(baris, 'NIK wajib diisi');
  if (!/^\d{16}$/.test(nik)) return gagal(baris, 'NIK harus terdiri dari 16 digit angka');

  const namaLengkap = ambil(row, 'nama_lengkap');
  if (!namaLengkap) return gagal(baris, 'Nama lengkap wajib diisi');
  if (namaLengkap.length > 100) return gagal(baris, 'Nama lengkap maksimal 100 karakter');

  const jilid = ambil(row, 'jilid') || 'Jilid 1';
  if (jilid.length > 20) return gagal(baris, 'Jilid maksimal 20 karakter');

  const jenisKelamin = ambil(row, 'jenis_kelamin');
  if (jenisKelamin && !JENIS_KELAMIN_OPTIONS.includes(jenisKelamin)) {
    return gagal(baris, 'Jenis kelamin tidak valid (harus "Laki-laki" atau "Perempuan")');
  }

  const namaWali = ambil(row, 'nama_wali');
  if (namaWali.length > 100) return gagal(baris, 'Nama wali maksimal 100 karakter');
  const noTelpWali = ambil(row, 'no_telp_wali');
  if (noTelpWali.length > 20) return gagal(baris, 'Nomor telepon wali maksimal 20 karakter');
  const emailWali = ambil(row, 'email_wali');
  if (emailWali) {
    if (emailWali.length > 100) return gagal(baris, 'Email wali maksimal 100 karakter');
    if (!isValidEmail(emailWali)) return gagal(baris, 'Email wali tidak valid');
  }

  // Kosong → hari ini; DATEONLY menerima string 'YYYY-MM-DD' langsung
  const tglMendaftar = validasiTanggal(ambil(row, 'tgl_mendaftar')) || formatTanggalLokal(new Date());

  const isSubsidi = parseBoolean(ambil(row, 'is_subsidi'), false);
  if (isSubsidi === undefined) return gagal(baris, 'Nilai is_subsidi tidak valid (gunakan true/false/1/0)');
  const statusAktif = parseBoolean(ambil(row, 'status_aktif'), true);
  if (statusAktif === undefined) return gagal(baris, 'Nilai status_aktif tidak valid (gunakan true/false/1/0)');

  return {
    baris,
    ok: true,
    data: {
      nik,
      nama_lengkap: namaLengkap,
      jilid,
      jenis_kelamin: jenisKelamin || null,
      alamat: ambil(row, 'alamat') || null,
      nama_wali: namaWali || null,
      no_telp_wali: noTelpWali || null,
      email_wali: emailWali || null,
      tgl_mendaftar: tglMendaftar,
      is_subsidi: isSubsidi,
      status_aktif: statusAktif,
    },
  };
}

function validasiStrukturSpp(row) {
  const baris = row.baris;
  const nik = ambil(row, 'nik');
  if (!nik) return gagal(baris, 'NIK wajib diisi');

  const tahunRaw = ambil(row, 'tahun');
  if (!/^\d+$/.test(tahunRaw)) return gagal(baris, 'Tahun tidak valid (harus 2000-2100)');
  const tahun = Number.parseInt(tahunRaw, 10);
  if (tahun < 2000 || tahun > 2100) return gagal(baris, 'Tahun tidak valid (harus 2000-2100)');

  const bulanRaw = ambil(row, 'bulan');
  if (!/^\d+$/.test(bulanRaw)) return gagal(baris, 'Bulan tidak valid (harus 1-12)');
  const bulan = Number.parseInt(bulanRaw, 10);
  if (bulan < 1 || bulan > 12) return gagal(baris, 'Bulan tidak valid (harus 1-12)');

  const nominal = parseNominal(ambil(row, 'nominal'));
  if (nominal === null) return gagal(baris, 'Nominal tidak valid');

  const metode = ambil(row, 'metode') || 'Tunai';
  if (!METODE_SPP.includes(metode)) {
    return gagal(baris, 'Metode tidak valid (harus "Tunai" atau "Transfer")');
  }

  const keterangan = ambil(row, 'keterangan');
  if (keterangan.length > 500) return gagal(baris, 'Keterangan maksimal 500 karakter');

  // Tanggal transaksi SPP: kosong → resolveSppTransactionDate (persis
  // route POST /api/pembayaran); diisi → tanggal eksplisit tengah hari lokal.
  const tglBayarRaw = ambil(row, 'tgl_bayar');
  let tanggalTransaksi;
  let tglBayar;
  if (tglBayarRaw) {
    tanggalTransaksi = parseTanggalLokal(tglBayarRaw);
    if (!tanggalTransaksi) return gagal(baris, 'Tanggal bayar tidak valid (format YYYY-MM-DD)');
    tglBayar = validasiTanggal(tglBayarRaw);
  } else {
    tanggalTransaksi = resolveSppTransactionDate(tahun, bulan);
    tglBayar = formatTanggalLokal(tanggalTransaksi);
  }

  return {
    baris,
    ok: true,
    data: {
      nik,
      tahun_spp: tahun,
      bulan_spp: bulan,
      nominal,
      tgl_bayar: tglBayar,
      tanggal_transaksi: tanggalTransaksi, // Date yang dipakai saat commit
      metode_bayar: metode,
      keterangan: keterangan || null,
      // Impor SPP selalu lunas — kolom status tidak didukung (lihat header)
      status_bayar: 'lunas',
    },
  };
}

function validasiStrukturInfak(row) {
  const baris = row.baris;
  const namaDonatur = ambil(row, 'nama_donatur');
  if (!namaDonatur) return gagal(baris, 'Nama donatur wajib diisi');
  if (namaDonatur.length > 100) return gagal(baris, 'Nama donatur maksimal 100 karakter');

  const nominal = parseNominal(ambil(row, 'nominal'));
  if (nominal === null) return gagal(baris, 'Nominal tidak valid');

  const tglTerima = validasiTanggal(ambil(row, 'tgl_terima'));
  if (!tglTerima) return gagal(baris, 'Tanggal terima wajib diisi (format YYYY-MM-DD)');

  const catatan = ambil(row, 'catatan');
  if (catatan.length > 500) return gagal(baris, 'Catatan maksimal 500 karakter');

  return {
    baris,
    ok: true,
    data: {
      nama_donatur: namaDonatur,
      nominal,
      tgl_terima: tglTerima,
      catatan: catatan || null,
    },
  };
}

function validasiStrukturPengeluaran(row) {
  const baris = row.baris;
  const judul = ambil(row, 'judul');
  if (!judul) return gagal(baris, 'Judul wajib diisi');
  if (judul.length > 150) return gagal(baris, 'Judul maksimal 150 karakter');

  const nominal = parseNominal(ambil(row, 'nominal'));
  if (nominal === null) return gagal(baris, 'Nominal tidak valid');

  const tglKeluar = validasiTanggal(ambil(row, 'tgl_keluar'));
  if (!tglKeluar) return gagal(baris, 'Tanggal keluar wajib diisi (format YYYY-MM-DD)');

  const kategori = ambil(row, 'kategori') || 'Lainnya';
  if (!KATEGORI_PENGELUARAN.includes(kategori)) {
    return gagal(baris, 'Kategori tidak valid (harus salah satu dari: ' + KATEGORI_PENGELUARAN.join(', ') + ')');
  }

  const catatan = ambil(row, 'catatan');
  if (catatan.length > 500) return gagal(baris, 'Catatan maksimal 500 karakter');

  return {
    baris,
    ok: true,
    data: {
      judul,
      nominal,
      tgl_keluar: tglKeluar,
      kategori,
      catatan: catatan || null,
    },
  };
}

// ── Fase 2: pra-cek DB (batch) + duplikat dalam berkas ───────

/**
 * Validasi seluruh baris: fase 1 (struktur, murni) lalu fase 2
 * (pra-cek DB per jenis + duplikat dalam berkas).
 *
 * @param {{ baris: number, data: Record<string,string> }[]} rows - hasil parseCsv
 * @param {string} jenis - 'santri' | 'spp' | 'infak' | 'pengeluaran'
 * @returns {Promise<{baris:number,status:string,pesan?:string,data?:object}[]>}
 *          status: 'valid' | 'error' | 'dilewati'
 */
async function validasiBatch(rows, jenis) {
  // Fase 1 — struktur murni per baris (tanpa DB)
  const struktur = rows.map((row) => {
    if (jenis === 'santri') return validasiStrukturSantri(row);
    if (jenis === 'spp') return validasiStrukturSpp(row);
    if (jenis === 'infak') return validasiStrukturInfak(row);
    return validasiStrukturPengeluaran(row);
  });

  const hasil = struktur.map((s) =>
    s.ok ? null : { baris: s.baris, status: 'error', pesan: s.pesan }
  );

  // Fase 2a — santri: NIK sudah ada di DB → dilewati; berulang di
  // dalam berkas (yang akan ditulis) → error
  if (jenis === 'santri') {
    const niks = [...new Set(struktur.filter((s) => s.ok).map((s) => s.data.nik))];
    const terdaftar = new Set();
    if (niks.length > 0) {
      const existing = await Santri.findAll({
        where: { nik: { [Op.in]: niks } },
        attributes: ['nik'],
      });
      existing.forEach((s) => terdaftar.add(s.nik));
    }

    const nikDilihat = new Set();
    struktur.forEach((s, i) => {
      if (!s.ok) return;
      if (terdaftar.has(s.data.nik)) {
        hasil[i] = { baris: s.baris, status: 'dilewati', pesan: 'NIK sudah terdaftar' };
        return;
      }
      if (nikDilihat.has(s.data.nik)) {
        hasil[i] = { baris: s.baris, status: 'error', pesan: PESAN_DUPLIKAT_BERKAS };
        return;
      }
      nikDilihat.add(s.data.nik);
      hasil[i] = { baris: s.baris, status: 'valid', data: s.data };
    });
    return hasil;
  }

  // Fase 2b — spp: cari santri by NIK, cek pembayaran yang sudah tercatat
  if (jenis === 'spp') {
    const barisOk = struktur.filter((s) => s.ok);
    const niks = [...new Set(barisOk.map((s) => s.data.nik))];
    const petaSantri = new Map();
    if (niks.length > 0) {
      const daftarSantri = await Santri.findAll({
        where: { nik: { [Op.in]: niks } },
        attributes: ['id', 'nik', 'nama_lengkap'],
      });
      daftarSantri.forEach((s) => petaSantri.set(s.nik, s));
    }

    const santriIds = [...new Set([...petaSantri.values()].map((s) => Number(s.id)))];
    const tahunList = [...new Set(barisOk.map((s) => s.data.tahun_spp))];
    const sudahTercatat = new Set();
    if (santriIds.length > 0 && tahunList.length > 0) {
      const existing = await PembayaranSPP.findAll({
        where: {
          santri_id: { [Op.in]: santriIds },
          tahun_spp: { [Op.in]: tahunList },
        },
        attributes: ['santri_id', 'tahun_spp', 'bulan_spp'],
      });
      existing.forEach((p) => sudahTercatat.add(`${p.santri_id}|${p.tahun_spp}|${p.bulan_spp}`));
    }

    const kunciDilihat = new Set();
    struktur.forEach((s, i) => {
      if (!s.ok) return;
      const santri = petaSantri.get(s.data.nik);
      if (!santri) {
        hasil[i] = {
          baris: s.baris,
          status: 'error',
          pesan: `Santri dengan NIK ${s.data.nik} tidak ditemukan. Impor santri terlebih dahulu.`,
        };
        return;
      }

      s.data.santri_id = Number(santri.id);
      s.data.nama_santri = santri.nama_lengkap;
      const kunci = `${s.data.santri_id}|${s.data.tahun_spp}|${s.data.bulan_spp}`;

      // Sudah ada di DB → dilewati (BUKAN error — berkas bisa diimpor ulang)
      if (sudahTercatat.has(kunci)) {
        hasil[i] = { baris: s.baris, status: 'dilewati', pesan: 'Sudah tercatat' };
        return;
      }
      // Duplikat di dalam berkas yang akan ditulis ganda → error
      if (kunciDilihat.has(kunci)) {
        hasil[i] = { baris: s.baris, status: 'error', pesan: PESAN_DUPLIKAT_BERKAS };
        return;
      }
      kunciDilihat.add(kunci);
      hasil[i] = { baris: s.baris, status: 'valid', data: s.data };
    });
    return hasil;
  }

  // Fase 2c — infak / pengeluaran: baris yang SELURUH field petanya
  // identik dengan baris lain di berkas yang sama → error
  const kunciDilihat = new Set();
  struktur.forEach((s, i) => {
    if (!s.ok) return;
    const kunci = JSON.stringify(s.data);
    if (kunciDilihat.has(kunci)) {
      hasil[i] = { baris: s.baris, status: 'error', pesan: PESAN_DUPLIKAT_BERKAS };
      return;
    }
    kunciDilihat.add(kunci);
    hasil[i] = { baris: s.baris, status: 'valid', data: s.data };
  });
  return hasil;
}

function hitungRingkasan(hasil) {
  const ringkasan = { total: hasil.length, valid: 0, dilewati: 0, error: 0 };
  for (const item of hasil) {
    if (item.status === 'valid') ringkasan.valid += 1;
    else if (item.status === 'dilewati') ringkasan.dilewati += 1;
    else ringkasan.error += 1;
  }
  return ringkasan;
}

// POST - Impor massal data historis via CSV: dry-run atau commit
export async function POST(request) {
  let t;
  let guard;

  try {
    // Gate izin modul impor_data (aksi write)
    const denied = await requirePermission(request, 'impor_data', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const body = await request.json();
    const { jenis, csv, dry_run, pin } = body || {};

    // ── Validasi murah (sebelum PIN & guard) ──
    if (!JENIS_IMPOR.includes(jenis)) {
      throw new ValidationError('Jenis impor tidak valid (harus santri, spp, infak, atau pengeluaran)');
    }
    if (typeof csv !== 'string' || !csv.trim()) {
      throw new ValidationError('Data CSV wajib diisi');
    }
    if (csv.length > MAKS_CSV) {
      throw new ValidationError('Berkas terlalu besar (maksimal sekitar 2 MB). Pecah menjadi beberapa berkas.');
    }

    const parsed = parseCsv(csv);
    if (parsed.header.length === 0) {
      throw new ValidationError('Berkas CSV kosong atau tidak memiliki baris header');
    }
    if (parsed.rows.length === 0) {
      throw new ValidationError('Berkas CSV tidak memiliki baris data');
    }
    if (parsed.rows.length > MAKS_BARIS) {
      throw new ValidationError('Maksimal 1000 baris data per sekali impor. Pecah berkas menjadi beberapa bagian.');
    }

    const isDryRun = Boolean(dry_run);

    // ── PIN wajib (sama seperti pencatatan manual) ──
    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    // ── Idempotency: dry_run ikut payload supaya pratinjau & eksekusi
    //    dengan key yang sama tidak saling menelan (payload beda = konflik) ──
    const guardResult = await claimIdempotency({
      request,
      route: '/api/impor',
      actorScope: 'admin',
      actorId: auth.user.id,
      ttlMs: 15 * 60 * 1000,
      payload: {
        jenis,
        dry_run: isDryRun,
        csv_hash: hashString(csv),
      },
    });
    if (!guardResult.success) {
      return guardResult.response;
    }
    guard = guardResult.guard;

    // ── Validasi seluruh baris (dry-run dan commit sama-sama
    //    menjalankan pra-cek DB ini) ──
    const hasil = await validasiBatch(parsed.rows, jenis);
    const ringkasan = hitungRingkasan(hasil);

    // ── DRY RUN: tidak ada yang ditulis, hanya laporan ──
    if (isDryRun) {
      return respondWithGuard(guard, {
        success: true,
        pesan:
          ringkasan.error > 0
            ? `Pratinjau selesai: ${ringkasan.error} baris error — perbaiki berkas sebelum eksekusi.`
            : `Pratinjau selesai: ${ringkasan.valid} baris siap diimpor, ${ringkasan.dilewati} baris dilewati.`,
        dry_run: true,
        ringkasan,
        hasil,
      }, 200);
    }

    // ── COMMIT: all-or-nothing — satu baris error pun = tidak ada yang ditulis ──
    if (ringkasan.error > 0) {
      return respondWithGuard(guard, {
        success: false,
        pesan: 'Impor dibatalkan: masih ada baris error pada berkas. Tidak ada data yang ditulis.',
        dry_run: false,
        ringkasan,
        hasil,
      }, 400);
    }

    t = await sequelize.transaction();
    const timeConfig = getClientTimeConfig(request);
    const idTercatat = [];

    for (const item of hasil) {
      if (item.status !== 'valid') continue;
      const data = item.data;

      // Santri — tidak memakai kode invoice
      if (jenis === 'santri') {
        const santriBaru = await Santri.create({
          no_absen: null,
          nik: data.nik,
          nama_lengkap: data.nama_lengkap,
          jenis_kelamin: data.jenis_kelamin,
          jilid: data.jilid,
          alamat: data.alamat,
          nama_wali: data.nama_wali,
          no_telp_wali: data.no_telp_wali,
          email_wali: data.email_wali,
          // DATEONLY — string 'YYYY-MM-DD' langsung dipakai
          tgl_mendaftar: data.tgl_mendaftar,
          status_aktif: data.status_aktif,
          is_subsidi: data.is_subsidi,
        }, { transaction: t });
        idTercatat.push(Number(santriBaru.id));
        continue;
      }

      if (jenis === 'spp') {
        // Kode invoice tahan-tabrakan antar-lambda (cek DB dalam transaksi t)
        const kodeInvoice = await generateKodeInvoiceUnique(
          'SPP',
          timeConfig,
          (k) => PembayaranSPP.findOne({ where: { kode_invoice: k }, transaction: t, attributes: ['id'] })
        );
        const pembayaran = await PembayaranSPP.create({
          kode_invoice: kodeInvoice,
          santri_id: data.santri_id,
          admin_id: auth.user.id,
          tgl_bayar: data.tanggal_transaksi,
          bulan_spp: data.bulan_spp,
          tahun_spp: data.tahun_spp,
          nominal: data.nominal,
          status_bayar: 'lunas',
          metode_bayar: data.metode_bayar,
          keterangan: data.keterangan,
        }, { transaction: t });
        idTercatat.push(Number(pembayaran.id));

        // Impor SPP selalu lunas → selalu masuk kas; tanggal ekonomi =
        // tanggal transaksi ter-resolve (dukungan backdate)
        await postJournal(t, {
          sourceTable: SOURCE_TABLES.PEMBAYARAN_SPP,
          sourceId: pembayaran.id,
          entryType: ENTRY_TYPES.ORIGINAL,
          jenis: 'Masuk',
          nominal: data.nominal,
          tglEkonomi: data.tanggal_transaksi,
          keterangan: `SPP ${data.nama_santri} - Bulan ${data.bulan_spp}/${data.tahun_spp}`,
          adminId: auth.user.id,
        });
        continue;
      }

      if (jenis === 'infak') {
        const kodeTransaksi = await generateKodeInvoiceUnique(
          'INF',
          timeConfig,
          (k) => InfakSedekah.findOne({ where: { kode_transaksi: k }, transaction: t, attributes: ['id'] })
        );
        const infak = await InfakSedekah.create({
          kode_transaksi: kodeTransaksi,
          nama_donatur: data.nama_donatur,
          nominal: data.nominal,
          catatan: data.catatan,
          // Tiru route infak: new Date(tgl_terima)
          tgl_terima: new Date(data.tgl_terima),
          admin_id: auth.user.id,
        }, { transaction: t });
        idTercatat.push(Number(infak.id));

        // Jurnal kas 'Masuk' — tanggal ekonomi = tanggal terima (backdate)
        await postJournal(t, {
          sourceTable: SOURCE_TABLES.INFAK_SEDEKAH,
          sourceId: infak.id,
          entryType: ENTRY_TYPES.ORIGINAL,
          jenis: 'Masuk',
          nominal: data.nominal,
          tglEkonomi: new Date(data.tgl_terima),
          keterangan: `Infak/Sedekah dari ${data.nama_donatur}`,
          adminId: auth.user.id,
        });
        continue;
      }

      // jenis === 'pengeluaran'
      const kodePengeluaran = await generateKodeInvoiceUnique(
        'OUT',
        timeConfig,
        (k) => Pengeluaran.findOne({ where: { kode_pengeluaran: k }, transaction: t, attributes: ['id'] })
      );
      const pengeluaran = await Pengeluaran.create({
        kode_pengeluaran: kodePengeluaran,
        judul: data.judul,
        nominal: data.nominal,
        catatan: data.catatan,
        // DATEONLY — string 'YYYY-MM-DD' langsung dipakai
        tgl_keluar: data.tgl_keluar,
        admin_id: auth.user.id,
        kategori: data.kategori,
      }, { transaction: t });
      idTercatat.push(Number(pengeluaran.id));

      // Jurnal kas 'Keluar' — tanggal ekonomi = tanggal keluar (backdate).
      // String 'YYYY-MM-DD' dipakai langsung sebagai tglEkonomi (DATEONLY).
      await postJournal(t, {
        sourceTable: SOURCE_TABLES.PENGGELUARAN,
        sourceId: pengeluaran.id,
        entryType: ENTRY_TYPES.ORIGINAL,
        jenis: 'Keluar',
        nominal: data.nominal,
        tglEkonomi: data.tgl_keluar,
        keterangan: data.judul,
        adminId: auth.user.id,
      });
    }

    await t.commit();
    t = null;

    const ringkasanBackup = {
      jenis,
      dry_run: false,
      total_baris: ringkasan.total,
      berhasil: ringkasan.valid,
      dilewati: ringkasan.dilewati,
      error: ringkasan.error,
      id_tercatat: idTercatat,
    };

    // SATU backup untuk seluruh batch (try/catch sendiri — transaksi sudah commit)
    try {
      await createBackup(`Impor CSV ${LABEL_JENIS[jenis]}`, TABEL_JENIS[jenis], null, ringkasanBackup, auth.user.id);
    } catch (backupErr) {
      console.error('Gagal membuat backup:', backupErr);
    }

    // SATU baris audit log untuk seluruh batch
    try {
      await Log.create({
        level: 'INFO',
        context: 'IMPOR_CSV',
        message: `[${auth.user.username}] Impor ${jenis}: ${ringkasan.valid} berhasil, ${ringkasan.dilewati} dilewati`,
        detail: JSON.stringify(ringkasanBackup),
      });
    } catch (_) {}

    // KEPUTUSAN: TIDAK mengirim email apa pun untuk impor — satu impor bisa
    // berisi ratusan baris; email per baris = spam. Audit tetap utuh via Log + Backup.

    return respondWithGuard(guard, {
      success: true,
      pesan: `Impor ${jenis} selesai: ${ringkasan.valid} data dicatat, ${ringkasan.dilewati} dilewati`,
      dry_run: false,
      ringkasan,
      hasil,
    }, 201);
  } catch (error) {
    if (t) { try { await t.rollback(); } catch (_) {} }
    if (error instanceof ValidationError) {
      return guard
        ? respondWithGuard(guard, { success: false, pesan: error.message }, 400)
        : NextResponse.json({ success: false, pesan: error.message }, { status: 400 });
    }
    // Tabrakan unique constraint (mis. dua impor berkas sama dijalankan
    // bersamaan — unique santri+tahun+bulan kena di commit): all-or-nothing
    // tetap terjamin karena transaksi di-rollback; balas 409 yang ramah.
    if (error?.name === 'SequelizeUniqueConstraintError') {
      return guard
        ? respondWithGuard(guard, { success: false, pesan: 'Sebagian baris sudah tercatat di database. Jalankan pratinjau ulang lalu impor sisa baris yang belum tercatat.' }, 409)
        : NextResponse.json({ success: false, pesan: 'Sebagian baris sudah tercatat di database. Jalankan pratinjau ulang lalu impor sisa baris yang belum tercatat.' }, { status: 409 });
    }
    await releaseGuard(guard);
    console.error('Impor CSV error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
