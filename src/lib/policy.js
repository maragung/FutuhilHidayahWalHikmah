// ============================================================
// Kebijakan akses (RBAC) modul TPQ.
//
// FILE INI CLIENT-SAFE: hanya berisi konstanta & fungsi murni,
// TIDAK ada import model DB / jsonwebtoken di top-level.
// requirePermission() mengimpor modul server (auth & next/server)
// secara DINAMIS di dalam tubuh fungsi, sehingga komponen client
// yang mengimpor { can, MODULES, ROLE_DEFAULTS } tidak menyeret
// dependensi server ke dalam bundel browser.
//
// Kontrak dengan verifyAuth() (FIX-1):
//   auth.user.akses   → object | null  (matriks izin per modul)
//   auth.user.jabatan → string        (mis. 'Bendahara')
// Bila akses null (belum dikonfigurasi), fallback ke ROLE_DEFAULTS
// berdasarkan jabatan.
// ============================================================

// Daftar ID modul (id = nama menu/route map)
export const MODULES = [
  'santri',
  'bayar_spp',
  'infak',
  'pengeluaran',
  'pembayaran_lain',
  'jurnal',
  'laporan',
  'export_data',
  'impor_data',
  'kelola_admin',
  'role',
  'absensi',
  'kegiatan',
  'prestasi',
  'saran',
  'pengaturan',
  'alumni',
  'notifikasi_email',
  'cleanup_jurnal',
  'keuangan_ringkasan',
];

// Label bahasa Indonesia untuk UI (sidebar, matriks Kelola Akses, dsb.)
export const MODULE_LABELS = {
  santri: 'Data Santri',
  bayar_spp: 'Pembayaran SPP',
  infak: 'Infak/Sedekah',
  pengeluaran: 'Pengeluaran',
  pembayaran_lain: 'Pembayaran Lain (Kegiatan)',
  jurnal: 'Jurnal Kas',
  laporan: 'Laporan',
  export_data: 'Export Data',
  impor_data: 'Impor Data Historis',
  kelola_admin: 'Kelola Admin',
  role: 'Kelola Role & Akses',
  absensi: 'Absensi',
  kegiatan: 'Kegiatan',
  prestasi: 'Buku Prestasi',
  saran: 'Kotak Saran',
  pengaturan: 'Pengaturan',
  alumni: 'Alumni',
  notifikasi_email: 'Notifikasi Email',
  cleanup_jurnal: 'Cleanup Jurnal',
  keuangan_ringkasan: 'Ringkasan Keuangan',
};

// Alias singkat supaya import { LABEL } juga tersedia
export const LABEL = MODULE_LABELS;

// Jenis aksi atas sebuah modul
export const ACTIONS = {
  VIEW: 'view',
  WRITE: 'write',
  DELETE: 'delete',
};

// Izin default per jabatan (dipakai hanya bila akses admin null/belum
// dikonfigurasi). is_super = akses penuh ke semua modul & aksi.
export const ROLE_DEFAULTS = {
  Developer: {
    is_super: true,
  },
  'Pimpinan TPQ': {
    is_super: true,
  },
  Sekretaris: {
    santri: { view: true, write: true },
    saran: { view: true, write: true },
    absensi: { view: true, write: true },
    prestasi: { view: true, write: true },
    kegiatan: { view: true, write: true },
    alumni: { view: true, write: true },
    laporan: { view: true },
    export_data: { view: true },
    bayar_spp: { view: true },
    infak: { view: true },
    pembayaran_lain: { view: true, write: true },
    pengeluaran: { view: true },
    pengaturan: { view: true },
  },
  Bendahara: {
    bayar_spp: { view: true, write: true },
    infak: { view: true, write: true },
    pengeluaran: { view: true, write: true },
    pembayaran_lain: { view: true, write: true },
    jurnal: { view: true },
    laporan: { view: true },
    export_data: { view: true },
    impor_data: { view: true, write: true },
    keuangan_ringkasan: { view: true },
    santri: { view: true },
    pengaturan: { view: true },
    kegiatan: { view: true, write: true },
  },
  Pengajar: {
    santri: { view: true },
    absensi: { view: true, write: true },
    prestasi: { view: true, write: true },
    kegiatan: { view: true },
    bayar_spp: { view: true },
  },
  Lainnya: {
    santri: { view: true },
  },
};

/**
 * Cek izin akses seorang admin terhadap sebuah modul & aksi.
 *
 * @param {object|null|undefined} akses - matriks izin per modul ({ santri: { view: true } })
 *        atau object berisi { is_super: true }. null/undefined = belum dikonfigurasi.
 * @param {string} modul - salah satu dari MODULES.
 * @param {string} aksi - salah satu dari ACTIONS (default 'view').
 * @param {string|null} jabatanFallback - jabatan admin, dipakai untuk fallback
 *        ROLE_DEFAULTS bila akses null/undefined.
 * @returns {boolean} true bila diizinkan.
 */
export function can(akses, modul, aksi = ACTIONS.VIEW, jabatanFallback = null) {
  // Akses super (mis. Developer / Pimpinan TPQ): lolos semua cek
  if (akses && typeof akses === 'object' && !Array.isArray(akses) && akses.is_super) {
    return true;
  }

  // Bila akses belum dikonfigurasi (null/undefined) → pakai default jabatan
  if (akses === null || akses === undefined) {
    const defaults = jabatanFallback ? ROLE_DEFAULTS[jabatanFallback] : null;
    if (!defaults) return false;
    if (defaults.is_super) return true;
    const modulAkses = defaults[modul];
    if (!modulAkses) return false;
    if (modulAkses === true) return true; // bentuk sederhana: seluruh aksi diizinkan
    return Boolean(modulAkses[aksi]);
  }

  // Akses terkonfigurasi tapi bukan object yang dikenal → tolak
  if (typeof akses !== 'object' || Array.isArray(akses)) {
    return false;
  }

  // Cek matriks izin eksplisit per modul
  const modulAkses = akses[modul];
  if (!modulAkses) return false;
  if (modulAkses === true) return true; // bentuk sederhana: seluruh aksi diizinkan
  if (typeof modulAkses !== 'object') return false;
  return Boolean(modulAkses[aksi]);
}

// CATATAN: guard server requirePermission() dipindahkan ke
// '@/lib/policy-guard' agar file ini tetap murni client-safe
// (import dinamis pun tetap dibundel webpack ke bundle browser).

