const fs = require('fs');
const path = require('path');
const dotenvPath = path.resolve(__dirname, '../../.env.local');
const dotenvFallback = path.resolve(__dirname, '../../.env');
require('dotenv').config({ path: fs.existsSync(dotenvPath) ? dotenvPath : dotenvFallback });
const { Op, DataTypes } = require('sequelize');
const { sequelize, Admin, Role, Santri, PembayaranSPP, InfakSedekah, Pengeluaran, JurnalKas, Backup, Saran, Pengaturan, Kegiatan, PembayaranLain, Log, BukuPrestasiSantri, IdempotencyKey } = require('./models');

const ROLES_DEFAULT = [
  { id: 6, nama_role: 'Developer',    level: 0, is_system: true, deskripsi: 'Developer / Super Admin – akses penuh termasuk kelola Pimpinan', akses_default: null },
  { id: 1, nama_role: 'Pimpinan TPQ', level: 1, is_system: true, deskripsi: 'Pimpinan / Kepala TPQ – akses penuh', akses_default: null },
  { id: 2, nama_role: 'Sekretaris',   level: 2, is_system: true, deskripsi: 'Sekretaris – kelola santri & laporan', akses_default: JSON.stringify(['dashboard','santri','tambah_santri','bayar','pembayaran_lain','laporan','jurnal','saran','notifikasi','prestasi_santri','export_database']) },
  { id: 3, nama_role: 'Bendahara',    level: 3, is_system: true, deskripsi: 'Bendahara – kelola keuangan',          akses_default: JSON.stringify(['dashboard','santri','bayar','pembayaran_lain','infak','pengeluaran','dana','jurnal','laporan','pengaturan','notifikasi','prestasi_santri','export_database']) },
  { id: 4, nama_role: 'Pengajar',     level: 4, is_system: true, deskripsi: 'Pengajar / Ustadz – akses terbatas',  akses_default: JSON.stringify(['santri','prestasi_santri','laporan','saran','notifikasi','akun']) },
  { id: 5, nama_role: 'Lainnya',      level: 5, is_system: true, deskripsi: 'Role lainnya – akses terbatas',       akses_default: JSON.stringify(['dashboard']) },
];

// ── Util skema idempoten (cek information_schema sebelum ALTER) ────────────
async function columnExists(tableName, columnName) {
  const [rows] = await sequelize.query(
    'SELECT COUNT(*) AS jumlah FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    { replacements: [tableName, columnName] }
  );
  return Number(rows?.[0]?.jumlah || 0) > 0;
}

async function indexExists(tableName, indexName) {
  const [rows] = await sequelize.query(
    'SELECT COUNT(*) AS jumlah FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
    { replacements: [tableName, indexName] }
  );
  return Number(rows?.[0]?.jumlah || 0) > 0;
}

// Tambah kolom tautan sumber ledger ke jurnal_kas (idempoten)
async function ensureJurnalKasLedgerColumns() {
  if (!(await columnExists('jurnal_kas', 'source_table'))) {
    await sequelize.query('ALTER TABLE `jurnal_kas` ADD COLUMN `source_table` VARCHAR(30) NULL');
    console.log('✅ Kolom jurnal_kas.source_table ditambahkan');
  }
  if (!(await columnExists('jurnal_kas', 'source_id'))) {
    await sequelize.query('ALTER TABLE `jurnal_kas` ADD COLUMN `source_id` INT NULL');
    console.log('✅ Kolom jurnal_kas.source_id ditambahkan');
  }
  if (!(await columnExists('jurnal_kas', 'entry_type'))) {
    await sequelize.query("ALTER TABLE `jurnal_kas` ADD COLUMN `entry_type` VARCHAR(12) NULL DEFAULT 'ORIGINAL'");
    console.log('✅ Kolom jurnal_kas.entry_type ditambahkan');
  }
}

// Index pendukung pencarian & pelaporan (idempoten)
async function ensurePerformanceIndexes() {
  const daftarIndex = [
    ['jurnal_kas', 'idx_jurnal_referensi_kode', '`referensi_kode`'],
    ['jurnal_kas', 'idx_jurnal_tgl_jenis', '`tgl_transaksi`, `jenis`'],
    ['infak_sedekah', 'idx_infak_tgl_terima', '`tgl_terima`'],
    ['pengeluaran', 'idx_pengeluaran_tgl_keluar', '`tgl_keluar`'],
    ['pengeluaran', 'idx_pengeluaran_kategori', '`kategori`'],
    ['logs', 'idx_logs_created_at', '`created_at`'],
    ['backup_log', 'idx_backup_log_created_at', '`created_at`'],
    ['backup_log', 'idx_backup_log_tabel', '`tabel`'],
    ['santri', 'idx_santri_status_aktif', '`status_aktif`'],
    ['santri', 'idx_santri_nama_lengkap', '`nama_lengkap`'],
  ];
  for (const [tabel, index, kolom] of daftarIndex) {
    try {
      if (!(await indexExists(tabel, index))) {
        await sequelize.query(`CREATE INDEX \`${index}\` ON \`${tabel}\` (${kolom})`);
        console.log(`✅ Index ${index} pada ${tabel} dibuat`);
      }
    } catch (error) {
      // Best-effort: kegagalan satu index tidak boleh menggagalkan migrasi
      console.warn(`⚠️ Lewati index ${index} pada ${tabel}: ${error.message}`);
    }
  }
}

// Backfill best-effort: tautkan baris jurnal lama ke tabel sumber
// berdasarkan referensi_kode (prefix ADJ-/REV- menentukan entry_type).
async function backfillJurnalSourceRefs() {
  let rows;
  try {
    rows = await sequelize.query(
      'SELECT id, referensi_kode FROM jurnal_kas WHERE source_table IS NULL',
      { type: sequelize.QueryTypes.SELECT }
    );
  } catch (error) {
    console.warn(`⚠️ Backfill tautan sumber jurnal dilewati: ${error.message}`);
    return;
  }

  if (!rows || rows.length === 0) {
    console.log('✅ Backfill tautan sumber jurnal: tidak ada baris perlu diproses');
    return;
  }

  // Muat peta kode → (tabel, id) dari keempat tabel sumber sekali saja (hemat query)
  const daftarSumber = [
    { tabel: 'pengeluaran', kolom: 'kode_pengeluaran' },
    { tabel: 'infak_sedekah', kolom: 'kode_transaksi' },
    { tabel: 'pembayaran_spp', kolom: 'kode_invoice' },
    { tabel: 'pembayaran_lain', kolom: 'kode_invoice' },
  ];
  const petaKode = new Map();
  for (const sumber of daftarSumber) {
    try {
      const list = await sequelize.query(
        `SELECT id, \`${sumber.kolom}\` AS kode FROM \`${sumber.tabel}\``,
        { type: sequelize.QueryTypes.SELECT }
      );
      for (const item of list) {
        const kode = String(item.kode || '').trim();
        if (kode && !petaKode.has(kode)) {
          petaKode.set(kode, { source_table: sumber.tabel, source_id: item.id });
        }
      }
    } catch (error) {
      console.warn(`⚠️ Backfill: gagal membaca ${sumber.tabel}: ${error.message}`);
    }
  }

  let tertaut = 0;
  let gagal = 0;
  const t = await sequelize.transaction();
  for (const row of rows) {
    try {
      const ref = String(row.referensi_kode || '');
      // Tentukan jenis entri dari prefix referensi lama
      let entryType = 'ORIGINAL';
      let kode = ref;
      if (ref.startsWith('ADJ-')) {
        entryType = 'ADJUSTMENT';
        kode = ref.slice(4);
      } else if (ref.startsWith('REV-')) {
        entryType = 'REVERSAL';
        kode = ref.slice(4);
      }
      kode = kode.trim();

      // Cari kode sumber di tabel-tabel transaksi; bila tidak ketemu,
      // tetap set entry_type saja (source_table/source_id dibiarkan NULL)
      const tautan = petaKode.get(kode) || null;
      await sequelize.query(
        'UPDATE jurnal_kas SET entry_type = ?, source_table = ?, source_id = ? WHERE id = ?',
        {
          replacements: [entryType, tautan ? tautan.source_table : null, tautan ? tautan.source_id : null, row.id],
          transaction: t,
        }
      );
      if (tautan) tertaut += 1;
    } catch (error) {
      // Best-effort: lanjut ke baris berikutnya saat satu baris gagal
      gagal += 1;
      console.warn(`⚠️ Backfill jurnal id ${row.id} dilewati: ${error.message}`);
    }
  }
  await t.commit();
  console.log(`✅ Backfill tautan sumber jurnal selesai (${tertaut}/${rows.length} baris tertaut${gagal > 0 ? `, ${gagal} baris gagal dilewati` : ''})`);
}

async function migrate() {
  try {
    console.log('🔄 Memulai migrasi database...');

    // Test koneksi
    await sequelize.authenticate();
    console.log('✅ Koneksi database berhasil!');

    // Sync semua model (buat tabel)
    await sequelize.sync({ alter: true });
    console.log('✅ Semua tabel berhasil dibuat/diupdate!');
    console.log('   • Kolom no_absen tersedia di tabel santri (nullable, integer)');

    // Kolom ledger jurnal_kas (source_table/source_id/entry_type) + backfill
    // tautan sumber untuk baris lama — semuanya idempoten.
    await ensureJurnalKasLedgerColumns();
    await backfillJurnalSourceRefs();

    await sequelize.query(`
      UPDATE jurnal_kas
      SET tanggal_aksi = tgl_transaksi
      WHERE tanggal_aksi IS NULL
    `);
    await sequelize.query(`
      ALTER TABLE jurnal_kas
      MODIFY COLUMN tanggal_aksi DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    `);
    console.log('✅ Kolom tanggal_aksi jurnal_kas berhasil disinkronkan dari tgl_transaksi');

    // Index pendukung pencarian & pelaporan (idempoten)
    await ensurePerformanceIndexes();

    // Sinkronkan role default sistem untuk instalasi baru maupun lama
    for (const role of ROLES_DEFAULT) {
      const existingRole = await Role.findOne({ where: { id: role.id } });
      if (!existingRole) {
        await Role.create(role);
      } else {
        await existingRole.update({
          nama_role: role.nama_role,
          level: role.level,
          is_system: role.is_system,
          deskripsi: role.deskripsi,
          akses_default: role.akses_default,
        });
      }
    }
    console.log('✅ Role default sistem berhasil disinkronkan');

    // Cek apakah admin sudah ada
    const adminCount = await Admin.count();
    if (adminCount === 0) {
      // Buat admin default dengan role Developer.
      // Kredensial TIDAK hardcode: baca dari env BOOTSTRAP_ADMIN_*.
      // Di production tanpa env -> tolak (jangan pernah memakai kredensial default di produksi).
      const bootstrapUsername = process.env.BOOTSTRAP_ADMIN_USERNAME || 'developer';
      const bootstrapEmail = process.env.BOOTSTRAP_ADMIN_EMAIL || '';
      const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
      const bootstrapPin = process.env.BOOTSTRAP_ADMIN_PIN;

      if (!bootstrapPassword || !bootstrapPin) {
        if (process.env.NODE_ENV === 'production') {
          throw new Error(
            'Admin pertama belum ada. Set BOOTSTRAP_ADMIN_PASSWORD dan BOOTSTRAP_ADMIN_PIN ' +
            'di environment sebelum menjalankan migrasi di production.'
          );
        }
        console.warn(
          '⚠  BOOTSTRAP_ADMIN_PASSWORD / BOOTSTRAP_ADMIN_PIN tidak diset — admin default DIBUATKAN ' +
          'tanpa kredensial tebakan. Set env lalu jalankan ulang, atau setel password/PIN setelah ' +
          'login via akun lain. (Production menolak menjalankan migrasi tanpa env ini.)'
        );
      }

      const devRole = await Role.findOne({ where: { nama_role: 'Developer' } });
      await Admin.create({
        nama_lengkap: 'Developer',
        jabatan: 'Developer',
        role_id: devRole ? devRole.id : 6,
        username: bootstrapUsername,
        email: bootstrapEmail,
        // Bila env tidak diset di dev: pakai password acak per-jalankan agar
        // tidak ada kredensial tebakan yang bisa dipakai untuk login.
        password: bootstrapPassword || require('crypto').randomBytes(16).toString('hex'),
        pin: bootstrapPin || require('crypto').randomInt(100000, 1000000).toString(),
      });
      console.log('✅ Admin default berhasil dibuat (jabatan: Developer)!');
      console.log(`   Username: ${bootstrapUsername}`);
      if (bootstrapPassword && bootstrapPin) {
        console.log('   Password/PIN: sesuai env BOOTSTRAP_ADMIN_PASSWORD / BOOTSTRAP_ADMIN_PIN');
      } else {
        console.log('   Password/PIN: dibuat acak — jalankan ulang dengan env BOOTSTRAP_ADMIN_* bila perlu login.');
      }
    } else {
      // Migrasi: ubah jabatan akun developer dari Pimpinan TPQ menjadi Developer
      const devAdmin = await Admin.findOne({ where: { username: 'developer' } });
      if (devAdmin && devAdmin.jabatan === 'Pimpinan TPQ') {
        const devRole = await Role.findOne({ where: { nama_role: 'Developer' } });
        await devAdmin.update({ jabatan: 'Developer', role_id: devRole ? devRole.id : 6 });
        console.log('✅ Jabatan akun developer dimigrasi: Pimpinan TPQ → Developer');
      }

      const pimpinan = await Admin.findOne({ where: { jabatan: 'Pimpinan TPQ' } });
      if (pimpinan && !pimpinan.username) {
        await pimpinan.update({ username: 'pimpinan' });
        console.log('✅ Username default untuk Pimpinan TPQ diset: pimpinan');
      }

      const adminsMissingUsername = await Admin.findAll({
        where: {
          [Op.or]: [{ username: null }, { username: '' }],
        },
      });
      if (adminsMissingUsername.length > 0) {
        for (const admin of adminsMissingUsername) {
          const emailLocal = (admin.email || '').split('@')[0];
          let base = emailLocal || `user${admin.id}`;
          base = base.toLowerCase().replace(/[^a-z0-9._-]/g, '.').replace(/\.+/g, '.');
          base = base.replace(/^\.+|\.+$/g, '');
          if (base.length < 3) base = `user${admin.id}`;
          if (base.length > 45) base = base.slice(0, 45);

          let candidate = base;
          let suffix = 1;
          while (await Admin.count({ where: { username: candidate } })) {
            candidate = `${base}${suffix}`;
            if (candidate.length > 50) {
              candidate = candidate.slice(0, 50 - String(suffix).length) + suffix;
            }
            suffix += 1;
          }

          await admin.update({ username: candidate });
          console.log(`✅ Username diset untuk ${admin.email}: ${candidate}`);
        }
      }
    }

    // Buat pengaturan default
    const settingsCount = await Pengaturan.count();

    // Set terima_email_perubahan = true hanya untuk admin yang belum punya nilai (NULL)
    const [affectedRows] = await Admin.update(
      { terima_email_perubahan: true },
      { where: { terima_email_perubahan: null } }
    );
    if (affectedRows > 0) {
      console.log(`✅ ${affectedRows} admin di-set terima_email_perubahan = true (default)`);
    }

    if (settingsCount === 0) {
      await Pengaturan.bulkCreate([
        { kunci: 'nama_tpq', nilai: 'TPQ Futuhil Hidayah Wal Hikmah', keterangan: 'Nama TPQ' },
        { kunci: 'nominal_spp_non_subsidi', nilai: '40000', keterangan: 'Nominal SPP non subsidi (Rp)' },
        { kunci: 'nominal_spp_subsidi', nilai: '30000', keterangan: 'Nominal SPP subsidi (Rp)' },
        { kunci: 'warna_non_subsidi', nilai: '#04B816', keterangan: 'Warna audit santri non subsidi' },
        { kunci: 'warna_subsidi', nilai: '#045EB8', keterangan: 'Warna audit santri subsidi' },
        { kunci: 'tahun_mulai_pembukuan', nilai: String(new Date().getFullYear()), keterangan: 'Tahun mulai pembukuan' },
        { kunci: 'alamat_tpq', nilai: '', keterangan: 'Alamat TPQ' },
        { kunci: 'no_telp_tpq', nilai: '', keterangan: 'Nomor telepon TPQ' },
        { kunci: 'smtp_host', nilai: '', keterangan: 'SMTP Host (opsional, override env var GMAIL_SMTP_HOST)' },
        { kunci: 'smtp_port', nilai: '', keterangan: 'SMTP Port (opsional, override env var GMAIL_SMTP_PORT)' },
      ]);
      console.log('✅ Pengaturan default berhasil dibuat!');
    } else {
      // Pastikan setting SMTP host/port tersedia untuk instalasi lama (kredensial dari env saja)
      const smtpKeys = ['smtp_host', 'smtp_port'];
      for (const kunci of smtpKeys) {
        const exists = await Pengaturan.findOne({ where: { kunci } });
        if (!exists) {
          await Pengaturan.create({ kunci, nilai: '', keterangan: `SMTP override: ${kunci}` });
        }
      }
      console.log('✅ Setting SMTP dipastikan tersedia');
    }

    console.log('');
    console.log('🎉 Migrasi database selesai!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error migrasi:', error.message);
    process.exit(1);
  }
}

migrate();
