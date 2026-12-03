# CHANGES — Perbaikan Komprehensif (Audit Keamanan, Keuangan, UX, Infrastruktur)

Branch: `fix/audit-comprehensive` (basis: `main`)

Dokumen ini merangkum seluruh perbaikan hasil audit mendalam. Lihat bagian
"Catatan Migrasi & Breaking Changes" di bawah sebelum deploy.

---

## 1. Keamanan & Autentikasi

### 1.1 Bypass token captcha → autentikasi (KRITIS — tertutup)
- `src/lib/auth.js`: semua token sesi kini membawa klaim `typ: 'auth'`;
  `verifyAuth()` menolak token tanpa klaim tersebut.
- `src/lib/captcha.js`: secret captcha DIPISAH dari secret auth
  (`CAPTCHA_SECRET`, default diturunkan dari `sha256(JWT_SECRET + ':captcha')`).
  Token captcha dan token sesi tidak bisa saling dipertukarkan.
- Teruji runtime: token captcha dipakai sebagai `Authorization: Bearer` kini ditolak 401.

### 1.2 Kode captcha bocor di payload JWT (KRITIS — tertutup)
- Kode captcha TIDAK PERNAH lagi dikirim sebagai plaintext di payload token.
  Kini payload hanya berisi `codeHash` (HMAC-SHA256) + `jti` + `exp`.
- Kode captcha kini 6 karakter (dulu 3), dibangkitkan `crypto.randomInt`
  (dulu `Math.random`), verifikasi timing-safe.
- Dua halaman publik yang mati karena validasi "6 karakter" vs kode 3 karakter
  kini konsisten (captcha 6, validasi UI 6).

### 1.3 Brute force login & endpoint sensitif (KRITIS — tertutup)
- `POST /api/auth/login`: rate limit 10/15 menit per IP + lockout per-username
  (5 gagal → 15 menit).
- `GET /api/captcha`: rate limit 30/menit per IP (teruji runtime: menit ke-30 → 429).
- `PUT /api/admin/pin` (verifikasi PIN): rate limit 10/15 menit.
- `GET /api/publik/santri/[nik]`: rate limit 20/15 menit (anti enumerasi NIK).
- `POST /api/saran`: rate limit 5/15 menit (anti spam).

### 1.4 Kredensial default & backdoor (KRITIS — tertutup)
- `src/lib/seed.js`: kredensial super-admin TIDAK lagi hardcode. Baca dari env
  `BOOTSTRAP_ADMIN_PASSWORD` + `BOOTSTRAP_ADMIN_PIN` (wajib di produksi; refuse
  bila kosong). Default dev-only dengan warning tegas.
- `POST /api/admin` (admin baru): PIN wajib diisi 6 digit (default `123456` dihapus).
- `migrate.js`: blok mass-set PIN default `123456` untuk admin lama DIHAPUS.
- `GET|POST /api/dev/audit`: DEV_SECRET kini wajib di SEMUA mode (dulu: mode
  development tanpa DEV_SECRET = terbuka total). Hasil `raw:true` disanitasi
  (password, pin, smtp_pass tidak pernah dikembalikan).

### 1.5 Pengambilalihan akun senyap via field `pin` (KRITIS — tertutup)
- `PUT /api/admin/[id]`: field `pin` dihapus dari allowedFields — PIN target
  tidak bisa ditimpa oleh admin lain.
- Perubahan `akses`/`jabatan`/`is_active` kini mewajibkan `verify_pin`
  (PIN si PELAKU). UI Kelola Akses ikut disesuaikan (mengirim `verify_pin`).
- `DELETE /api/admin/[id]`: akun Developer hanya bisa dihapus/nonaktifkan oleh
  sesama Developer (`isSuperAdmin` dipakai). Pimpinan tidak bisa melumpuhkan
  akun Developer.

### 1.6 Kebocoran hash password/PIN via export & dev-audit (KRITIS — tertutup)
- `GET|POST /api/export/database`: `Admin.findAll` kini exclude
  `password`/`pin`; export terenkripsi kini memakai scrypt + salt per-file
  (dulu sha256(password) tanpa salt), password minimal 8 karakter.
- Format file terenkripsi naik versi (v2). Catatan: berkas v1 lama (bila ada di
  luar repo) tidak dapat dibuka oleh alat baru — regenerate dari export baru.

### 1.7 Sesi basi & admin nonaktif (TINGGI — tertutup)
- `verifyAuth()` kini me-re-fetch data Admin dari DB di setiap request:
  menolak admin yang telah dihapus/dinonaktifkan, dan menggunakan `jabatan` +
  `akses` TERKINI (bukan snapshot JWT 7-30 hari).
- Konsekuensi: semua token lama (tanpa klaim `typ`) otomatis logout setelah
  deploy — user web dan aplikasi mobile TPQ Link perlu login ulang SEKALI.

### 1.8 Lain-lain keamanan
- `src/proxy.js` (BARU, pengganti `middleware.js` sesuai konvensi Next 16):
  halaman `/admin/*` tanpa cookie sesi → redirect ke login (dengan `?redirect=`).
  Dukungan `?redirect=` di halaman login (hanya path internal, anti open-redirect).
- `next.config.js`: CSP penuh, CORS multi-origin benar (echo hanya origin
  terdaftar, `Vary: Origin`), header kustom diizinkan
  (`x-idempotency-key`, `x-client-timezone`, `x-cron-secret`).
- `/api/publik/santri/[nik]`: menambah `metode_bayar` pada riwayat (mengisi
  kolom "Metode" di cek-pembayaran yang selama ini kosong).

## 2. Logika Keuangan / Ledger (akar bug "edit pengeluaran" berulang)

### 2.1 Modul ledger tunggal (BARU: `src/lib/ledger.js`)
Semua penulisan jurnal kini lewat satu modul dengan kontrak tegas:
- `postJournal(t, {...})` — entry ORIGINAL/ADJUSTMENT/REVERSAL dengan
  `source_table`/`source_id`/`entry_type` baru, validasi nominal integer > 0.
- `adjustSource(t, {...delta...})` — penyesuaian bertanggal ekonomi transaksi
  (bukan `new Date()` server).
- `reverseAllForSource(t, {...})` — pembalikan berdasarkan ENTRI JURNAL yang
  benar-benar ada (bukan nominal tabel sumber), otomatis tidak melakukan apa-apa
  untuk transaksi yang tidak pernah masuk kas (mis. SPP belum lunas).
- `updateSourceDate(t, {...})` — perubahan tanggal sumber menyinkronkan
  `tgl_transaksi` jurnal tanpa menyentuh saldo.

### 2.2 Skema jurnal diperkuat
- `JurnalKas` + kolom `source_table`, `source_id`, `entry_type` + index
  (`referensi_kode`, `(source_table, source_id, entry_type)`,
  `(tgl_transaksi, jenis)`).
- `src/lib/migrate.js`: ADD COLUMN idempoten + backfill best-effort (ADJ-/REV-
  prefix → tautan sumber) + 10 index performa (jurnal, infak, pengeluaran,
  logs, backup_log, santri). Loop `MODIFY COLUMN` massal ke semua tabel
  DIHAPUS; mass-set PIN default DIHAPUS.

### 2.3 Bug kas aktif yang diperbaiki
- **Edit pengeluaran** (bug utama 10 commit): komentar "No journal adjustment
  needed" dihapus — perubahan nominal & tanggal kini otomatis menulis entri
  penyesuaian via ledger; tanggal invalid → 400 (dulu silent-ignore).
- **Double-count pelunasan parsial SPP**: dua blok `if` yang bisa dobel
  diganti SATU rumus `delta = (akanMasukKas ? newNominal : 0) −
  (sudahMasukKas ? oldNominal : 0)` — menangani parsial→lunas,
  lunas→belum_lunas (kini dibalik dari kas), dan ubah nominal.
- **DELETE pembayaran belum_lunas mengurangi kas**: kini hanya membalik entri
  jurnal yang benar-benar ada (belum_lunas tidak pernah masuk kas → tidak dibalik).
- **ADJ infak/pembayaran-lain bertanggal `new Date()`**: kini bertanggal
  ekonomi transaksi (bug "jurnal muncul di bulan salah" tertutup).
- **Flag `gabung_saldo_utama` dibaca ulang saat hapus**: kini reversal hanya
  terjadi bila entri ORIGINAL memang ada (semantik dibekukan saat pembuatan).
- Validasi nominal rupiah: integer positif (>0) di POST/PUT pengeluaran, infak,
  pembayaran-lain, SPP (dulu 0/NaN/pecahan bisa lolos).
- `findByPk` di PUT/DELETE keuangan kini `transaction + lock: LOCK.UPDATE`
  (anti race double-reversal).
- `createBackup` setelah commit dibungkus try/catch (tidak lagi 500 palsu
  padahal transaksi berhasil).
- `GET /api/dana`: `is_consistent` hardcode `true` DIHAPUS — kini hasil
  rekonsiliasi NYATA (`src/lib/reconcile.js`); total SPP tahun hanya yang
  benar-benar masuk kas; field baru `piutang_spp` (tunggakan belum lunas).
- `GET /api/jurnal`: akses kini via policy (Developer, Pimpinan, Bendahara) —
  Bendahara akhirnya bisa melihat buku kas; sort/filter seragam `tgl_transaksi`.
- Cleanup jurnal: snapshot `createBackup` + `Log` sebelum hapus; gate
  Developer+PIN tetap.

### 2.4 RBAC server-side (BARU: `src/lib/policy.js` + `src/lib/policy-guard.js`)
- Matriks `admins.akses` kini benar-benar DIVALIDASI SERVER di semua endpoint
  keuangan, export, jurnal, cleanup, dana (via `requirePermission`).
- `policy.js` = konstanta murni + `can()` (client-safe, dipakai sidebar &
  Kelola Akses); `policy-guard.js` = guard server-only.
- Fallback `ROLE_DEFAULTS` per jabatan bila akses belum dikonfigurasi.
- `/api/export` kini butuh izin `export_data` (Pengajar tidak bisa lagi
  mengekspor NIK/jurnal).
- UI Kelola Akses menghasilkan efek nyata; daftar modul dinamis dari policy
  (menyertakan alumni, absensi, notifikasi_email, kelola_admin, cleanup_jurnal).

### 2.5 Cron integritas (BARU: `/api/cron/db-check`)
- Endpoint terlindungi `CRON_SECRET` (404 bila env kosong): menjalankan
  rekonsiliasi + deteksi duplikat SPP + orphan. Terdaftar di `vercel.json`
  (setiap hari 04:00 WIB).

### 2.6 Input data tahun lampau (backdate) tanpa merusak laporan (BARU)
- Prinsip: tanggal ekonomi transaksi (`tgl_keluar`/`tgl_terima`/`tgl_bayar`/
  `tgl_transaksi` jurnal/periode SPP) terpisah total dari waktu input
  (`tanggal_aksi`, `created_at`). Semua laporan/jurnal memfilter per tanggal
  ekonomi — data tahun lalu yang diinput hari ini tetap tampil di laporan
  periodenya, dan saldo kas terkini tidak berubah maknanya.
- `GET /api/jurnal`: field baru `saldo_awal_periode` (saldo sebelum periode
  filter) + `saldo_ekonomi` per baris (running balance diurutkan per tanggal
  ekonomi + id, bukan urutan input) + flag `is_backdate`. Kolom lama
  `saldo_berjalan` tetap dipertahankan (rantai entri = kas terkini).
- `GET /api/export` tipe jurnal: kolom tanggal = tanggal transaksi (ekonomi),
  kolom baru `dicatat` (waktu input), `saldo` = running balance urut tanggal,
  plus `saldo_awal_periode` di response. Dulu saldo per baris memakai rantai
  urutan input → menyesatkan bila ada entri backdate.
- `POST /api/pembayaran-lain`: `tgl_bayar` kini diterima dari body
  (dulu hardcode `new Date()`); ikut payload idempotency.
- UI: form tambah infak (Tanggal Terima), tambah pembayaran-lain (Tanggal
  Bayar), edit infak (tanggal) kini punya input tanggal + helper "boleh
  tanggal lampau". Halaman Jurnal: baris "Saldo Awal Periode", kolom "Tanggal
  Transaksi" + badge "Backdate" (tooltip waktu pencatatan), kolom saldo
  memakai `saldo_ekonomi`.
- **Anti-duplikat ramah migrasi**: cek "transaksi serupa baru saja dicatat"
  (10 menit) di POST pengeluaran/infak/pembayaran-lain kini memakai tanggal
  ekonomi (`tgl_keluar`/`tgl_terima`/`tgl_bayar`) sebagai bagian kunci
  duplikat — input massal data historis yang berulang (mis. "Listrik"
  Rp150.000 × 36 bulan) tidak lagi salah ditolak 409; duplikat sesungguhnya
  (detail sama + tanggal sama dalam 10 menit) tetap ditolak.

### 2.7 Saldo awal pembukuan (opening balance) untuk TPQ yang sudah berdiri lama (BARU)
- Tujuan: TPQ lama bisa "membuka pembukuan" — mengatur saldo kas awal per
  tanggal tertentu (biasanya tanggal lampau) TANPA memasukkan seluruh
  riwayat transaksi. Saldo awal ditulis sebagai entri `jurnal_kas`
  (source_table virtual `'saldo_awal'`, source_id 0 — konstanta
  `SALDO_AWAL_SOURCE_TABLE` di `ledger.js`, pola sama seperti
  `legacy_jurnal`; sengaja TIDAK masuk `SOURCE_TABLES` karena bukan tabel
  transaksi nyata) sehingga jurnal, laporan, dashboard kas, dan
  `saldo_awal_periode` otomatis benar.
- API BARU `GET|POST|PUT /api/saldo-awal` (gate modul `jurnal` view/write
  + verifyAuth + PIN + idempotency key, konvensi sama seperti
  pembayaran-lain): GET = kondisi saldo awal (ada, nominal aktif bersih,
  tanggal, keterangan, riwayat entri); POST = tolak 409 bila sudah ada
  entri ORIGINAL; PUT = 404 bila belum diatur, lalu SATU transaksi:
  `reverseAllForSource` seluruh entri lama + entri ORIGINAL baru —
  riwayat lama tetap terlihat sebagai pasangan ORIGINAL+REVERSAL dan
  rantai `saldo_berjalan` tetap utuh.
- Semantik: entri jenis Masuk bertanggal ekonomi → otomatis menjadi
  bagian `saldo_awal_periode` periode setelahnya (sum jurnal sebelum
  periode, tanpa filter sumber); saldo kas terkini (saldo_berjalan baris
  terakhir) langsung bertambah.
- UI: kartu "Saldo Awal Pembukuan" di halaman Jurnal (di atas filter) —
  nominal aktif + tanggal + keterangan + badge jumlah riwayat bila > 1
  entri, tombol Atur/Ubah; modal input nominal (rupiah bulat), tanggal
  (boleh lampau), keterangan opsional, PIN; sukses → refresh kartu +
  daftar jurnal.
- `reconcile.js` (perbaikan kritis): sisi "sumber kas" kini memasukkan
  `saldoAwalNet` (SUM Masuk − SUM Keluar entri `source_table='saldo_awal'`)
  — tanpa ini cron harian db-check melaporkan `selisihSumber` palsu
  sebesar saldo awal; per tahun dihitung dari tanggal ekonomi entri
  itu sendiri (konsisten dengan pendekatan mutasi-bersih-per-tahun).
- `cleanup-jurnal` tidak menyentuh entri ini: filternya spesifik referensi
  legacy `'ADJ-%'` + keterangan 'Penyesuaian pengeluaran', sedangkan entri
  saldo awal memakai referensi `saldo_awal-0`.
- TANPA email notifikasi untuk aksi ini — keputusan terdokumentasi: aksi
  setup satu kali, email hanya untuk aksi keuangan berulang (audit tetap
  terjaga via Log context `SALDO_AWAL` + Backup).

### 2.8 Impor massal data historis via CSV (dry-run + commit) (BARU)
- Tujuan: TPQ lama yang berpindah ke sistem ini tidak perlu mengetik
  ratusan baris riwayat satu per satu. Empat jenis impor: `santri`,
  `spp`, `infak`, `pengeluaran` — semua baris memakai tanggal ekonomi
  lampau sehingga otomatis masuk periode laporan yang benar (backdate,
  lihat §2.6), dan setiap baris transaksi tetap memicu `postJournal`
  dengan keterangan/prefix kode yang identik dengan route manualnya
  (SPP/INF/OUT).
- API BARU `POST /api/impor` (gate modul baru `impor_data` write +
  verifyAuth + PIN + idempotency; `dry_run` ikut payload supaya
  pratinjau & eksekusi tidak saling menelan): dua fase —
  (1) **dry-run**: validasi struktur tiap baris + pra-cek DB batch
  (santri by NIK, pembayaran yang sudah tercatat) + deteksi duplikat
  dalam berkas → hasil per baris `valid`/`dilewati`/`error` + ringkasan;
  (2) **commit**: all-or-nothing — satu baris error = tidak ada yang
  ditulis (400 + seluruh hasil); seluruh batch dalam SATU transaksi.
  Batas: ±2 MB / maks 1000 baris per impor.
- Parser CSV baru `src/lib/csv-parse.js` TANPA dependency: deteksi
  delimiter (`,`/`;`), BOM, field berkutip dengan escape `""`, CRLF/LF,
  baris komentar `#`, normalisasi header (spasi/dash → underscore), nomor
  baris = baris asli berkas sehingga pesan error menunjuk baris yang
  benar (termasuk field berkutip multi-baris).
- Semantik impor SPP: selalu `lunas` (kolom status tidak didukung);
  aturan bulan-berurutan POST normal SENGAJA tidak diberlakukan (alat
  migrasi — data lama boleh bolong); pembayaran yang sudah ada di DB
  → `dilewati` (berkas bisa diimpor ulang dengan aman); duplikat di
  dalam berkas yang akan ditulis ganda → error (melindungi unique
  constraint santri+tahun+bulan).
- Nominal fleksibel: `150000`, `150.000`, `150,000`, `Rp 150.000`,
  `150.000,00` — semuanya diterima; desimal non-nol ditolak.
- Modul RBAC baru `impor_data` ("Impor Data Historis"): default
  Bendahara view+write; admin dengan matriks akses eksplisit perlu
  diberi izin via Kelola Akses; role super tidak terpengaruh.
- UI BARU `/admin/impor`: kartu panduan urutan impor (1 Santri → 2 SPP
  → 3 Infak → 4 Pengeluaran), tombol Unduh Template per jenis (header +
  baris contoh), unggah berkas (FileReader) atau tempel teks, dry-run →
  tabel hasil per baris (badge valid/dilewati/error + pesan), tombol
  Jalankan Impor hanya aktif setelah pratinjau bersih, konfirmasi PIN,
  panel sukses dengan tautan ke halaman terkait.
- TANPA email untuk impor (ratusan baris = spam) — audit via SATU Log
  context `IMPOR_CSV` + SATU Backup (dengan daftar `id_tercatat`) per
  batch.

## 3. Frontend / UX

- **Beranda**: form cek pembayaran duplikat dihapus → kartu ajakan + link ke
  `/cek-pembayaran` (satu implementasi, bukan dua yang menyimpang).
- `/cek-pembayaran`: NIK dimasking `3204••••••••1234` + toggle lihat penuh;
  kolom Metode terisi; cabang "Tidak Aktif" diganti banner status jelas.
- **Sidebar admin**: menu difilter via `can()` dari policy (bukan hardcode
  `PENGAJAR_ALLOWED_PATHS`); menu baru **Absensi** dan **Notifikasi Email**;
  redirect default ke menu pertama yang diizinkan.
- **Halaman Absensi BARU** (`/admin/absensi`): presensi per tanggal, 4 status
  (hadir/sakit/izin/alpha), tandai semua hadir, pencarian, ringkasan + persen
  kehadiran, simpan batch dengan PIN (backend sudah ada, kini punya UI).
- **Kuitansi PDF BARU**: `GET /api/pembayaran/[id]/kuitansi` (jsPDF) — kop TPQ,
  rincian, terbilang, tanda tangan kasir; tombol "Kuitansi" per baris di
  halaman Bayar.
- Prestasi: `window.confirm` diganti `ConfirmDialog` ber-PIN; API PUT/DELETE
  kini mewajibkan PIN (konsisten dengan modul lain).
- `ConfirmDialog` akhirnya dipakai; semua input PIN seragam 6 digit
  (maxLength/inputMode/pattern/filter non-digit) di SELURUH halaman.
- `alert()` di halaman Saran diganti banner inline.
- Dropdown santri di Pembayaran Lain: `limit=500` + pencarian (dulu terpotong 50).
- Halaman yatim `/admin/export-database` DIHAPUS (duplikat Kelola Admin).
- `console.log` debug respons API di halaman Pengeluaran dihapus.
- Dead code `setDeepLink` di halaman Akun dibersihkan.

### 3.1 Penyempurnaan UI/UX menyeluruh (BARU)
- **Design system (`globals.css`)**: tombol kini punya shadow, efek tekan
  (`active:scale-[0.98]`), focus-ring & disabled-state konsisten di
  primary/secondary/danger; `input-field` punya state hover/disabled/placeholder;
  kartu lebih halus; tabel zebra + hover; menu sidebar aktif diberi aksen garis
  hijau; dukungan `prefers-reduced-motion`. Kelas baru dibagikan ke semua
  halaman: `.modal-backdrop`, `.modal-panel`, `.input-label`, `.help-text`,
  `.empty-state`.
- **Konsistensi lintas halaman (25+ halaman)**: emoji UI diganti ikon SVG
  inline (gaya stroke 24px seragam); empty state standar (ikon + judul + hint);
  modal standar (`modal-backdrop`/`modal-panel`) + semua input modal kini
  berlabel; tombol submit menampilkan spinner + "Menyimpan.../Memproses..."
  dan disabled saat loading; skeleton loading (SkeletonTable/SkeletonForm)
  menggantikan spinner kasar; paginasi dengan chevron SVG + chip halaman aktif;
  preview nominal "Rp ..." live di form keuangan; fade-in halaman.
- **Halaman kunci**: Bayar SPP — chip bulan terpilih jelas (hijau + centang),
  panel ringkasan santri/tahun/bulan/estimasi total, baris hasil pencarian
  santri dengan avatar & status terpilih; Laporan — pratinjau tabel sebelum
  export + status "Menyiapkan berkas..."; Jurnal — skeleton + refresh; Login —
  toggle lihat kata sandi, captcha rapi; Beranda — hero gradient hijau;
  404/error page dirapikan.
- **Aksesibilitas**: aria-label/aria-current/role pada sidebar & tombol ikon,
  Escape menutup sidebar mobile, label terhubung htmlFor/id.
- **Nol perubahan logika**: semua fetch, handler, state, payload API, dan nilai
  data (termasuk '✓' pada data laporan export) tetap identik — diverifikasi
  parse-check 32 file + audit diff + kompilasi Tailwind.

## 4. Infrastruktur / DB / Konfigurasi

- **Dependencies**: `@faker-js/faker` & `file-saver` dihapus (tidak terpakai);
  `xlsx` 0.18.5 → 0.20.3 dari CDN SheetJS (menutup CVE-2023-30533 &
  CVE-2024-22363).
- **`db.js`**: `DB_POOL_MAX` env (default 5, dari 10) + konstanta `DB_NAME`
  tunggal — 4 nilai default berbeda antar file disatukan
  (db/backup/restore/migration kini satu sumber).
- **79 panggilan `await sequelize.authenticate()`** per-request dihapus dari
  44 route (SELECT 1 ceremonial per request).
- **Backup** (`src/lib/backup.js`):
  - Password DB tidak pernah lagi muncul di command/log; `spawn` array-args
    (bebas injeksi shell) + `MYSQL_PWD` env.
  - Backup manual kini merekonstruksi **foreign key** dan **index/unique**
    dari information_schema (dulu: FK & constraint hilang total saat restore —
    sumber orphan/duplikat yang dideteksi db-check).
  - Serialisasi DATETIME zona +07:00 (dulu UTC → geser 7 jam saat restore).
- **Restore** (`src/lib/restore.js`): parser SQL yang menghormati kutip dan
  komentar; SEMUA statement dalam SATU transaksi, error pertama → rollback +
  exit(1) (fail-closed, dulu lanjut-saat-error).
- **Email**: `smtp_pass` di tabel `email_servers` kini terenkripsi
  AES-256-GCM (`EMAIL_ENC_KEY`, default diturunkan dari JWT_SECRET;
  backward-kompatibel dengan baris plaintext lama). Komentar palsu "disimpan
  terenkripsi" kini jadi kenyataan. Route email-server kini menulis
  `createBackup` (perubahan kredensial ter-audit) dan tidak pernah
  mengembalikan password.
- **`vercel.json`**: region `sin1` (dekat Indonesia), cron harian db-check.
- **`.env.example`**: `DB_NAME` disatukan + dokumentasi env baru
  (`BOOTSTRAP_*`, `CAPTCHA_SECRET`, `EMAIL_ENC_KEY`, `CRON_SECRET`, `DB_POOL_MAX`).
- `next.config.js`: CSP + CORS lihat 1.8.
- Hapus santri yang masih punya pembayaran → DITOLAK 400 (pakai "Luluskan"
  agar riwayat keuangan utuh); penghapusan kini atomik dalam transaksi.
- PUT santri: allowlist field eksplisit (mass-assignment ditutup).
- Dokumen per-insiden (DEBUG_PENGELUARAN.md dkk) dipindah ke `docs/archive/`.

---

## Catatan Migrasi & Breaking Changes (WAJIB DIBACA)

1. **Semua sesi logout sekali** setelah deploy (token lama tanpa klaim `typ`
   tidak diterima). User web & aplikasi mobile harus login ulang.
2. **Env baru** (lihat `.env.example`):
   - Produksi WAJIB: `JWT_SECRET` (sudah ada), dan saat bootstrap pertama:
     `BOOTSTRAP_ADMIN_PASSWORD` + `BOOTSTRAP_ADMIN_PIN` (untuk `db:seed`).
   - Disarankan: `CRON_SECRET` (mengaktifkan `/api/cron/db-check` di Vercel),
     `EMAIL_ENC_KEY` (kunci enkripsi smtp_pass, terpisah dari JWT_SECRET),
     `CAPTCHA_SECRET` (opsional), `DB_POOL_MAX` (opsional, default 5).
3. **Jalankan `npm install`** (xlsx pindah ke CDN SheetJS) lalu
   **`npm run db:migrate`** sekali di staging/produksi: menambah kolom
   jurnal (`source_table`, `source_id`, `entry_type`), backfill tautan sumber,
   dan membuat 10 index — semuanya idempoten dan non-destruktif.
4. **Kelola Akses**: perubahan akses/jabatan/status kini meminta PIN ANDA
   sendiri (bukan PIN target); pembuatan admin baru meminta PIN 6 digit.
5. **Hapus santri dengan riwayat pembayaran** kini ditolak — gunakan fitur
   "Luluskan".
6. Akses jurnal kini untuk Bendahara juga (dulu Developer saja); export data
   & laporan kini ditolak untuk role tanpa izin `export_data`.
7. Format file export terenkripsi naik ke v2 (scrypt + salt). File v1 lama
   tidak dibaca alat baru — buat ulang export bila diperlukan.
8. Deploy Vercel berikutnya otomatis memakai region sin1 + cron harian.

## Verifikasi yang telah dilakukan

- `next build` produksi sukses (61 halaman, semua route API + middleware proxy).
- Smoke test runtime: proxy redirect admin → login; captcha 200 + payload hanya
  `codeHash`; token captcha sebagai Bearer → 401; tanpa token → 401;
  rate limit captcha aktif (429 pada permintaan ke-29 dalam 1 menit).
- Verifikasi manual logika: rumus delta SPP tunggal; edit pengeluaran menulis
  penyesuaian jurnal; delete pengeluaran membalik entri jurnal via ledger.

## Yang direkomendasikan berikutnya (belum termasuk perbaikan ini)

- Migrasi state in-memory (rate-limit, lockout login, nonce QR) ke Redis/Upstash
  untuk efektivitas penuh di serverless multi-instance.
- Framework migrasi umzug + CI (lint + build + db-check) + test integrasi.
- Token versioning (`pv`) agar ganti password membatalkan semua sesi;
  migrasi token dari localStorage ke cookie httpOnly.

---

# TAHAP 2 — Eliminasi Sisa Fitur Ganda / Duplikat / Bertabrakan

Re-audit independen setelah tahap 1 menemukan 8 sisa konflik. Semuanya kini dituntaskan.

## A. Jurnal tunggal (konflik cleanup vs ledger)
- `api/cleanup/jurnal-pengeluaran` TIDAK LAGI menghapus baris jurnal langsung
  (dulu `jurnal.destroy()` merusak rantai `saldo_berjalan`). Kini tiap baris
  legacy dinetralkan lewat entri REVERSAL via `ledger.reverseLegacyEntry()`
  (sumber virtual `legacy_jurnal` = penanda idempotensi, tak bisa dinetralkan dua
  kali). Gate ganda (requirePermission + cek jabatan Developer) disederhanakan
  menjadi satu gate `cleanup_jurnal`. Halaman `admin/cleanup-jurnal` ikut
  dijelaskan ulang ("Netralkan Jurnal", bukan hapus).
- `reconcile.js` mengekspor `hitungInvarianInternal()` — SATU semantik invarian
  (round-2 eksak); `db-check.js` memakainya (dulu dua rumus berbeda).
- `repair-spp-transaction-dates.js`: salinan pribadi `resolveSppTransactionDate`
  dihapus, dimuat dari `utils.js`; ditandai jelas sebagai alat legacy one-off.

## B. SATU sistem izin (policy.js + policy-guard.js)
Semua gate paralel diganti `requirePermission()` — 33 route handler:
- `email-server`/`email-log`/`pengaturan/test-email` → `notifikasi_email`
  (dulu khusus jabatan Developer — kini diberikan via matriks akses).
- `pengaturan` → `pengaturan` (dulu array jabatan hardcode).
- `export/database` → `export_data` (dulu `ALLOWED` array).
- `santri` + `[id]`, `prestasi-santri` + `[id]` → `santri` / `prestasi`
  (dulu konstanta `ROLE_BISA_*`); semua proteksi bisnis tetap
  (blokir hapus santri berbayar, allowlist field, PIN).
- `admin` + `[id]`, `role` + `[id]` → `kelola_admin` / `role` + hierarki LEVEL
  dari tabel roles (bukan daftar nama hardcode): tidak bisa sentuh akun
  setingkat/lebih tinggi, tidak bisa self-promotion.
- Yang dulu TANPA gate sama sekali kini terlindungi: `kegiatan`, `kegiatan/[id]`,
  `absensi`, `role` GET, `saran` GET, `saran/[id]` PUT/DELETE, `pembayaran/status`.
- `ROLES_DEFAULT` kini SATU sumber: `src/lib/roles-data.js` (dipakai
  `seed.js`, `migrate.js`; array `akses_default` legacy dibuang — diverifikasi
  tidak pernah dibaca siapa pun). `isFullAccessRole`/`isSuperAdmin` di utils.js
  dihapus — definisi "akses penuh" tunggal = `policy.js ROLE_DEFAULTS[*].is_super`.

## C. Audit email tunggal
- `email.js` tidak lagi menulis ganda (dulu: `email_logs` + tabel `logs`
  untuk tiap event). Kini hanya `email_logs`; event yang dulu hanya masuk ke
  tabel lama tetap tercatat. Komentar konfigurasi SMTP dirapikan:
  satu jalur baca (tabel `email_servers` dulu → fallback env).
- `migrate.js`: kunci pengaturan mati `smtp_host`/`smtp_port` (dibaca siapa?
  tidak ada — hanya mengecoh) tidak lagi dibuat dan DIHAPUS otomatis dari
  instalasi lama.

## D. State serverless: Map memori → database
- `rate-limit.js`: kini DB-backed (tabel `rate_limit_hits`, 1 baris per hit,
  window dihitung via COUNT; fail-open bila DB error — login tak pernah mati).
  Semua pemanggil (login, app-login, qr-exchange, captcha, publik/santri/[nik],
  admin/pin, saran) sudah `await`.
- `qr-nonce.js`: kini DB-backed (tabel `qr_nonces`, simpan SHA-256 hash saja,
  konsumsi atomik `UPDATE ... WHERE used_at IS NULL` — jaminan one-time kini
  benar-benar berlaku lintas-lambda; fail-closed bila DB error).
- Counter kode invoice: `generateKodeInvoice` kini murni (tanpa Map);
  `generateKodeInvoiceUnique(prefix, options, existsFn)` memeriksa DB dalam
  transaksi lalu menambah suffix acak bila kode dasar sudah terpakai — dipakai
  pembayaran SPP, infak, pengeluaran, pembayaran-lain (tahan tabrakan antar-lambda).

## E. Migrasi aman
- `migrate.js`: `sequelize.sync({ alter: true })` DIHAPUS (dulu menulis-ulang
  definisi semua kolom tiap run dan bisa bertabrakan dengan migrasi manual).
  Kini `sync()` create-only + ALTER terjaga idempoten (informasi_schema):
  kolom ledger, `no_absen` (helper baru), `tanggal_aksi` NOT NULL (kini hanya
  bila masih nullable).

## Verifikasi Tahap 2

- `next build` produksi sukses ulang (semua route API + middleware, tanpa
  warning/error baru).
- `node --check` seluruh file yang diubah: lolos.
- Grep bukti: tidak ada lagi `jurnal.destroy()` di cleanup, `new Map` di
  rate-limit/qr-nonce, `alter: true`, `tulisLogLama`, `isFullAccessRole`,
  `ROLE_BISA_*` (kecuali aturan lapangan status santri), `akses_default` array.
- Catatan perilaku: default role non-super kehilangan beberapa aksi tulis/hapus
  (sesuai matriks `ROLE_DEFAULTS` policy.js) — berikan eksplisit lewat
  Kelola Admin bila TPQ menghendaki sebaliknya.

# Pembaruan UI/UX Modern (Desember 2026)

## A. Fondasi sistem desain
- Font: Plus Jakarta Sans via `next/font/google` (self-host saat build,
  variabel `--font-sans`), hirarki tipografi tracking-tight modern.
- Palet: primary emerald (50-950, ganti hijau generik), netral slate
  (ganti gray), semantik rose/amber/sky; aksen teal hanya untuk gradasi
  hero publik.
- `globals.css`: seluruh kelas komponen terpusat dirombak (nama kelas
  dipertahankan agar 25+ halaman otomatis ikut): tombol dengan shadow
  berwarna + fokus ring, badge pill dengan ring inset, tabel header slate
  uppercase, modal rounded-2xl + scale-in, sidebar gelap, skeleton shimmer
  slate, scrollbar halus, seleksi emerald. Kelas baru: `btn-ghost`,
  `card-hover`, `page-header`, `page-title`, `page-subtitle`, `stat-label`,
  `stat-value`, `icon-tile`, `empty-state-icon`, `sidebar-group-label`,
  `badge-neutral`.
- `tailwind.config.js`: palet primary emerald, fontFamily sans, shadow
  card/card-hover, animasi fade-in-up/scale-in.

## B. Shell admin
- Sidebar baru: gelap (slate-900/950), logo ubin gradasi emerald, menu
  dikelompokkan (Utama / Kesiswaan / Keuangan / Komunikasi / Sistem),
  item aktif pill emerald dengan ring, kartu user + logout di bawah.
- Topbar sticky baru: backdrop-blur, judul halaman aktif (dari menu),
  chip user di kanan; mobile: hamburger + brand. Konten max-w-7xl.
- RBAC, guard auth, redirect, Escape-close: TIDAK berubah (hanya tampilan).

## C. Seluruh halaman diselaraskan (25 halaman + 2 komponen bersama)
- Pola konsisten: page-header (judul/subjudul/aksi), kartu statistik
  (icon-tile + stat-label/value + card-hover), tabel di table-container,
  form grid-cols-1 sm:grid-cols-2, modal modern, empty-state berikon.
- Login admin: latar gradasi emerald penuh + lingkaran blur dekoratif,
  kartu putih rounded-2xl shadow-2xl, logo menimpa tepi kartu (z-index
  benar), placeholder captcha dipersingkat agar rapi di mobile.
- Halaman pubik (landing, kotak saran, cek pembayaran, 404, error):
  hero gradasi emerald/teal, kartu fitur card-hover, header sticky blur.
- Impor data historis: wizard 3 langkah bernomor + dropzone dashed.
- Migrasi palet menyeluruh: gray->slate, green/emerald->primary,
  red->rose, yellow->amber, blue->sky; logika/teks/aria tidak disentuh.

## Verifikasi
- `next build` produksi sukses (semua route, tanpa error/warning baru).
- `@babel/parser` lolos untuk seluruh file JS yang diubah (34 file).
- Verifikasi visual via headless browser + analisis citra: login (desktop
  + mobile), landing (desktop + mobile), kotak saran, shell dashboard
  (sidebar bergrup, topbar, kartu statistik) - semua render benar;
  satu bug z-index logo login ditemukan dan diperbaiki.
- Perubahan murni presentasi: tidak ada perubahan state, handler,
  fetch, props, id/name/value/onChange, teks Indonesia, atau aria-.

# Pemeriksaan Menyeluruh + Penyempurnaan Fitur (Desember 2026, tahap verifikasi)

Audit ulang seluruh sistem dengan 3 pemeriksaan paralel (halaman admin,
API/ledger, halaman publik + design system) — lalu semua temuan diperbaiki.
`next build` produksi sukses (65 halaman) dan seluruh file lolos parse.

## A. Keamanan & konsistensi RBAC
- **6 endpoint GET data keuangan kini digate `requirePermission(modul,'view')`**
  (dulu hanya `verifyAuth`): `/api/pengeluaran`, `/api/infak`,
  `/api/pembayaran`, `/api/pembayaran/[id]`, `/api/pembayaran-lain`,
  `/api/pembayaran-lain/[id]` — selaras dengan gate di handler
  POST/PUT/DELETE, menu sidebar, dan aplikasi Flutter (role resmi
  Bendahara/Pengajar sudah punya `bayar_spp` view).
- **Pembersihan log debug yang membocorkan data**: 22 `console.log` di
  `PUT /api/pengeluaran/[id]` + 18 di `POST /api/pengeluaran` dihapus —
  termasuk yang mencetak request body (berisi PIN admin) dan row lengkap
  ke log server. Log `[EMAIL] Terkirim` (redundan dengan tabel
  `email_logs`) juga dihapus. Yang tersisa hanya `console.error` di catch.
- **Pesan 500 generik** (tidak lagi membocorkan `error.message` internal):
  pengeluaran (POST/PUT), cleanup-jurnal. Route `dev/audit` sengaja
  tetap detail — alat diagnosis internal yang digerbang `DEV_SECRET`.

## B. Kekokohan transaksi & idempotency
- **PIN diverifikasi SEBELUM `claimIdempotency`** di POST pengeluaran &
  infak — dulu kegagalan PIN (403) meninggalkan record idempotency
  status PROCESSING sampai TTL 15 menit; replay dengan key sama salah
  ditolak 409 "masih diproses".
- **Rollback guard anti error ganda**: semua catch kini
  `if (t && !t.finished) { try { await t.rollback(); } catch (_) {} }`
  — error yang terjadi SETELAH commit (mis. update record idempotency
  gagal) tidak lagi melempar error kedua "transaction finished" dan
  mematikan handler tanpa respons. Diterapkan di: pengeluaran (3 handler),
  infak (2), pembayaran (2), pembayaran-lain (2), saldo-awal (2),
  cleanup-jurnal, impor.
- **Saldo awal anti race condition**: cek "sudah ada entri ORIGINAL?" &
  "belum diatur?" dipindah KE DALAM transaksi dengan `lock: t.LOCK.UPDATE`
  — dua POST/PUT bersamaan tidak bisa lagi menghasilkan dua entri
  ORIGINAL aktif.
- **Impor CSV**: `SequelizeUniqueConstraintError` di fase commit kini
  dibalas 409 ramah ("sebagian baris sudah tercatat, jalankan pratinjau
  ulang") — dulu 500 generik bila dua impor berkas sama berbalapan.
- **Validasi PUT pengeluaran selaras POST**: kategori enum
  (Gaji/Listrik/Sarana/Pembangunan/ATK/Lainnya), judul ≤150, catatan
  ≤500 — dulu edit bisa memasukkan nilai kategori arbitrer ke DB.
- **PUT SPP tidak lagi menimpa `tgl_bayar`** saat hanya nominal/metode
  yang diubah — `resolveSppTransactionDate` hanya dipanggil saat PERIODE
  (bulan/tahun) berubah; tanggal ekonomi asli pembayaran dipertahankan
  (dulu: bulan lampau direset ke tanggal 1, bulan berjalan digeser ke
  "sekarang", tanpa `updateSourceDate` sehingga tabel & jurnal bisa
  berbeda tanggal dalam bulan yang sama).
- **Daftar pembayaran publik terurut pasti**: include pembayaran di
  `/api/publik/santri/[nik]` diberi `separate: true` — tanpa ini
  `order` dalam include diabaikan Sequelize.

## C. Perbaikan fitur yang rusak/diam
- **Pagination Pembayaran Lain hidup kembali**: halaman membaca
  `data.totalPages`/`data.page` padahal API membalas
  `pagination.{total,halaman,limit,totalHalaman}` → `totalPages` selalu 1
  dan blok navigasi tidak pernah muncul (riwayat terpotong 20 baris).
- **Kolom Saldo ringkasan bulanan Dashboard benar**: memakai `item.netto`
  yang tidak pernah dikirim API (selalu "Rp 0") → kini dihitung
  `spp + infak − pengeluaran` per bulan.
- **Pesan "Data Tidak Konsisten" Dashboard informatif**: API `/api/dana`
  kini mengirim `saldo_verifikasi` (saldo hasil reconcile) — dulu selalu
  "Rp 0" karena field tidak pernah ada.
- **Kartu "Backup Terakhir" di halaman Dana hidup kembali**: API kini
  mengirim `backup_terakhir` (row Backup terbaru) — dulu dead code.
- **Badge metode bayar Pembayaran Lain**: perbandingan `'tunai'`
  (lowercase) vs data `'Tunai'` → semua badge salah warna; kunci
  perbandingan diperbaiki.

## D. Guard halaman selaras policy terpusat
- Jurnal Kas, Notifikasi Email, dan Pengaturan: guard hardcode jabatan
  diganti `can(akses, modul, 'view', jabatan)` — dulu Bendahara/Pimpinan/
  Sekretaris MELIHAT menu di sidebar lalu ditolak "Akses Terbatas" oleh
  halamannya sendiri. Kartu pintasan Notifikasi Email di Pengaturan juga
  mengikuti izin yang sama.

## E. UI/UX & aksesibilitas
- Favicon resmi `src/app/icon.svg` (ubin emerald + glyph putih) — dulu
  `<link rel=icon>` menunjuk `public/favicon.ico` yang tidak ada (404
  di semua halaman); `global-error.js` ditambahkan (error root layout
  kini tampil konsisten dengan desain).
- Aksesibilitas: pinch-zoom tidak lagi diblokir (`maximumScale` dihapus),
  focus-ring `outline-style` eksplisit antar-browser, kontras
  help-text/stat-label dinaikkan ke AA (slate-400 → slate-500),
  `ConfirmDialog` Escape di level window + fokus awal ke panel,
  aria-label logo login & tombol hapus berkas dev-audit.
- Konsistensi: `text-gray-800` → `text-slate-900` (ConfirmDialog),
  singkatan bulan 'Agt' → 'Agu' (cek-pembayaran), copy NIK "16 digit"
  diluruhkan menjadi "sesuai dokumen santri" (validasi tetap ≥10 digit),
  tabel notifikasi dibungkus `overflow-x-auto`, CSS mati dihapus
  (.no-print/.print-only/.animate-pulse-dot).
- Diputuskan TIDAK diubah (dampak > manfaat, terdokumentasi): nama kunci
  pagination lintas modul (halaman/totalHalaman vs page/totalPages —
  tiap pasangan route↔halaman sudah konsisten sendiri dan mengubahnya
  berisiko merusak klien Flutter), captcha publik via GET query (token
  single-use 5 menit), dan modal PIN inline di beberapa halaman
  (berfungsi baik; konsolidasi ke ConfirmDialog adalah refactor tersendiri).
