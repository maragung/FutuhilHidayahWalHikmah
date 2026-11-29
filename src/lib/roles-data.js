// ============================================================
// SUMBER TUNGGAL baris 6 role sistem (tabel `roles`).
//
// Ditulis dalam CommonJS (module.exports) agar bisa dikonsumsi
// oleh KEDUA dunia di repo ini:
//   - Route ESM Next.js   : import { ROLES_DEFAULT } from '@/lib/roles-data'
//   - Script npm CJS      : const { ROLES_DEFAULT } = require('./roles-data')
//     (dipakai src/lib/seed.js; src/lib/migrate.js juga harus memakainya)
//
// CATATAN akses_default: kolom ini adalah DATA MATI (legacy) — hasil
// investigasi tidak ada satu pun kode yang MEMBACA role.akses_default
// untuk memberi izin ke admin. Izin yang benar-benar dipakai adalah:
//   - src/lib/policy.js (ROLE_DEFAULTS fallback per jabatan) dan
//   - admins.akses (matriks per-admin, diatur lewat Kelola Admin).
// Karena itu semua baris di sini memakai akses_default: NULL, dan
// array legacy ('bayar', 'dana', 'export_database', dsb.) yang kuncinya
// tidak cocok dengan MODULES policy.js sudah dihapus sepenuhnya.
// ============================================================

const ROLES_DEFAULT = [
  { id: 6, nama_role: 'Developer',    level: 0, is_system: true, deskripsi: 'Developer / Super Admin – akses penuh termasuk kelola Pimpinan', akses_default: null },
  { id: 1, nama_role: 'Pimpinan TPQ', level: 1, is_system: true, deskripsi: 'Pimpinan / Kepala TPQ – akses penuh', akses_default: null },
  { id: 2, nama_role: 'Sekretaris',   level: 2, is_system: true, deskripsi: 'Sekretaris – kelola santri & laporan', akses_default: null },
  { id: 3, nama_role: 'Bendahara',    level: 3, is_system: true, deskripsi: 'Bendahara – kelola keuangan', akses_default: null },
  { id: 4, nama_role: 'Pengajar',     level: 4, is_system: true, deskripsi: 'Pengajar / Ustadz – akses terbatas', akses_default: null },
  { id: 5, nama_role: 'Lainnya',      level: 5, is_system: true, deskripsi: 'Role lainnya – akses terbatas', akses_default: null },
];

module.exports = { ROLES_DEFAULT };
