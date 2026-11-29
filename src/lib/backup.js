/**
 * Script Backup Database TPQ Futuhil Hidayah Wal Hikmah
 * Menggunakan mysqldump untuk backup seluruh data dan tabel
 * Format: SQL
 * Output: src/backup/
 *
 * Penggunaan:
 *   npm run db:backup
 *   node src/lib/backup.js
 *
 * Catatan keamanan:
 *   - Password database TIDAK PERNAH dicetak ke console maupun diletakkan di
 *     command line; dikirim ke mysqldump melalui environment variable MYSQL_PWD.
 *   - Semua argumen mysqldump dikirim sebagai array (spawn), sehingga bebas
 *     risiko shell injection (tidak perlu escaping/quoting manual).
 *
 * Catatan skema (backup manual):
 *   Urutan dump: DROP IF EXISTS -> CREATE TABLE TANPA foreign key/index ->
 *   INSERT data -> ALTER TABLE untuk memasang kembali FOREIGN KEY dan
 *   CREATE INDEX/UNIQUE INDEX yang direkonstruksi dari information_schema
 *   (KEY_COLUMN_USAGE, REFERENTIAL_CONSTRAINTS, STATISTICS).
 *   Urutan ini membuat dump aman di-restore walau ada ketergantungan antar tabel.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const dotenv = require('dotenv');

// Load environment variables
const dotenvPath = path.resolve(__dirname, '../../.env.local');
const dotenvFallback = path.resolve(__dirname, '../../.env');
dotenv.config({ path: fs.existsSync(dotenvPath) ? dotenvPath : dotenvFallback });

// Nama database diambil dari konstanta tunggal di db.js (satu sumber kebenaran,
// default 'tpq_futuhil_hidayah' — sama dengan README.md dan .env.example).
const { DB_NAME } = require('./db');

// Konfigurasi database dari environment
const config = {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || '3306',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: DB_NAME,
  ssl: process.env.DB_SSL === 'true',
};

// Folder backup
const BACKUP_DIR = path.resolve(__dirname, '../backup');

// Pastikan folder backup ada
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  console.log(`📁 Folder backup dibuat: ${BACKUP_DIR}`);
}

// Generate nama file backup
function generateFilename() {
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, -5);
  return `backup_${config.database}_${timestamp}.sql`;
}

// Escape string untuk SQL
function escapeString(str) {
  if (str === null || str === undefined) return 'NULL';
  return str.toString()
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

// Format nilai Date ke 'YYYY-MM-DD HH:mm:ss' pada zona waktu Asia/Jakarta (+07:00).
// PENTING: konsisten dengan timezone Sequelize ('+07:00') di src/lib/db.js.
// JANGAN pakai value.toISOString() (UTC) — akan menggeser waktu -7 jam saat restore.
function formatDateTimeWib(date) {
  // Trik locale 'sv-SE': toLocaleString menghasilkan bentuk 'YYYY-MM-DD HH:mm:ss'
  const sv = date.toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' });
  return sv.replace('T', ' '); // pengaman bila separator berbentuk 'T'
}

// Format value untuk SQL
function formatValue(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (value instanceof Date) {
    return `'${formatDateTimeWib(value)}'`;
  }
  if (Buffer.isBuffer(value)) {
    return `X'${value.toString('hex')}'`;
  }
  return `'${escapeString(value)}'`;
}

// Backup menggunakan mysqldump
function backupWithDump(outputFile) {
  return new Promise((resolve, reject) => {
    // Argumen dikirim sebagai ARRAY — bebas injeksi shell, tidak perlu escaping
    // untuk host/user/database yang mengandung karakter spesial.
    const args = [
      '-h', config.host,
      '-P', String(config.port),
      '-u', config.user,
      ...(config.ssl ? ['--ssl-mode=REQUIRED'] : []),
      '--single-transaction',   // konsisten snapshot InnoDB tanpa lock tabel
      '--quick',
      '--lock-tables=false',
      config.database,
    ];

    // Password dikirim via env MYSQL_PWD (dibaca otomatis oleh mysqldump),
    // TIDAK lewat flag -p<password> dan TIDAK dicetak ke console.
    const env = { ...process.env, MYSQL_PWD: config.password || '' };

    console.log('🔄 Menggunakan mysqldump...');
    // Log command TANPA password — aman untuk audit/log
    console.log(`📝 Command: mysqldump ${args.join(' ')} (password dikirim via env MYSQL_PWD)`);

    const out = fs.createWriteStream(outputFile);
    const child = spawn('mysqldump', args, { env });

    let stderr = '';
    let selesai = false; // pengaman agar promise hanya diselesaikan sekali

    const fallbackKeManual = () => {
      if (selesai) return;
      selesai = true;
      out.destroy();
      console.log('⚠️ mysqldump tidak tersedia, menggunakan backup manual...');
      resolve(false);
    };

    const gagal = (err) => {
      if (selesai) return;
      selesai = true;
      out.destroy();
      reject(err);
    };

    child.stdout.pipe(out);
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    out.on('error', gagal);

    child.on('error', (err) => {
      // ENOENT = binary mysqldump tidak terpasang → fallback ke backup manual
      if (err.code === 'ENOENT') {
        fallbackKeManual();
      } else {
        gagal(err);
      }
    });

    child.on('close', (code) => {
      if (selesai) return;
      if (code === 0) {
        out.end(() => {
          if (selesai) return;
          selesai = true;
          console.log('✅ mysqldump berhasil!');
          resolve(true);
        });
      } else if (stderr.includes('not found') || stderr.includes('recognized')) {
        fallbackKeManual();
      } else {
        gagal(new Error(`mysqldump error (exit ${code}): ${stderr || 'unknown error'}`));
      }
    });
  });
}

// Backup manual menggunakan Sequelize (tanpa mysqldump)
async function backupManual(outputFile) {
  console.log('🔄 Memulai backup manual...');

  const sequelize = require('./db');
  const { QueryTypes } = require('sequelize');

  try {
    await sequelize.authenticate();
    console.log('✅ Koneksi database berhasil!');

    // ── Metadata tabel (hanya BASE TABLE, urut nama) ──────────────────────
    const tableRows = await sequelize.query(
      `SELECT TABLE_NAME, ENGINE, TABLE_COLLATION
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
       ORDER BY TABLE_NAME`,
      { type: QueryTypes.SELECT }
    );
    const tables = tableRows.map((r) => r.TABLE_NAME);
    console.log(`📊 Ditemukan ${tables.length} tabel: ${tables.join(', ')}`);

    // ── Metadata kolom (pengganti describeTable: lebih akurat, termasuk AUTO_INCREMENT) ──
    const columnRows = await sequelize.query(
      `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
       ORDER BY TABLE_NAME, ORDINAL_POSITION`,
      { type: QueryTypes.SELECT }
    );
    const kolomPerTabel = new Map(); // tableName -> [meta kolom urut posisi]
    for (const row of columnRows) {
      if (!kolomPerTabel.has(row.TABLE_NAME)) kolomPerTabel.set(row.TABLE_NAME, []);
      kolomPerTabel.get(row.TABLE_NAME).push(row);
    }

    // ── Metadata FOREIGN KEY (information_schema.KEY_COLUMN_USAGE) ────────
    // Hanya baris dengan REFERENCED_TABLE_NAME IS NOT NULL yang merupakan FK.
    // Satu constraint bisa multi-kolom (composite) → dikelompokkan per nama.
    const fkRows = await sequelize.query(
      `SELECT kcu.TABLE_NAME, kcu.COLUMN_NAME, kcu.CONSTRAINT_NAME,
              kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME,
              kcu.ORDINAL_POSITION,
              rc.UPDATE_RULE, rc.DELETE_RULE
       FROM information_schema.KEY_COLUMN_USAGE kcu
       LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
              ON rc.CONSTRAINT_SCHEMA = kcu.TABLE_SCHEMA
             AND rc.CONSTRAINT_NAME   = kcu.CONSTRAINT_NAME
             AND rc.TABLE_NAME         = kcu.TABLE_NAME
       WHERE kcu.TABLE_SCHEMA = DATABASE()
         AND kcu.REFERENCED_TABLE_NAME IS NOT NULL
       ORDER BY kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION`,
      { type: QueryTypes.SELECT }
    );
    const fkPerTabel = new Map(); // tableName -> Map(constraintName -> def FK)
    for (const row of fkRows) {
      if (!fkPerTabel.has(row.TABLE_NAME)) fkPerTabel.set(row.TABLE_NAME, new Map());
      const perConstraint = fkPerTabel.get(row.TABLE_NAME);
      if (!perConstraint.has(row.CONSTRAINT_NAME)) {
        perConstraint.set(row.CONSTRAINT_NAME, {
          nama: row.CONSTRAINT_NAME,
          kolom: [],
          refTabel: row.REFERENCED_TABLE_NAME,
          refKolom: [],
          onDelete: row.DELETE_RULE || 'NO ACTION',
          onUpdate: row.UPDATE_RULE || 'NO ACTION',
        });
      }
      const fk = perConstraint.get(row.CONSTRAINT_NAME);
      fk.kolom.push(row.COLUMN_NAME);
      fk.refKolom.push(row.REFERENCED_COLUMN_NAME);
    }

    // ── Metadata INDEX non-PRIMARY (information_schema.STATISTICS) ────────
    // Dikelompokkan per (tabel, nama index); NON_UNIQUE=0 → index unik.
    const idxRows = await sequelize.query(
      `SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, COLUMN_NAME, SEQ_IN_INDEX
       FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE()
         AND INDEX_NAME <> 'PRIMARY'
       ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
      { type: QueryTypes.SELECT }
    );
    const idxPerTabel = new Map(); // tableName -> [def index]
    for (const row of idxRows) {
      if (!idxPerTabel.has(row.TABLE_NAME)) idxPerTabel.set(row.TABLE_NAME, []);
      const daftar = idxPerTabel.get(row.TABLE_NAME);
      let idx = daftar.find((d) => d.nama === row.INDEX_NAME);
      if (!idx) {
        idx = { nama: row.INDEX_NAME, unik: Number(row.NON_UNIQUE) === 0, kolom: [] };
        daftar.push(idx);
      }
      idx.kolom.push(row.COLUMN_NAME);
    }

    let sqlContent = '';

    // Header
    sqlContent += `-- ============================================================\n`;
    sqlContent += `-- Backup Database: ${config.database}\n`;
    sqlContent += `-- Tanggal: ${new Date().toISOString()}\n`;
    sqlContent += `-- Host: ${config.host}\n`;
    sqlContent += `-- Waktu diserialisasi dalam zona Asia/Jakarta (+07:00)\n`;
    sqlContent += `-- Catatan: FK & index dipasang kembali lewat ALTER TABLE di akhir\n`;
    sqlContent += `--          file agar urutan CREATE TABLE bebas ketergantungan.\n`;
    sqlContent += `-- ============================================================\n\n`;

    // Disable foreign key checks agar DROP TABLE aman urut apapun
    sqlContent += `SET FOREIGN_KEY_CHECKS = 0;\n\n`;

    // ── Per tabel: DROP IF EXISTS -> CREATE TANPA FK/index -> INSERT ──────
    for (const tableMeta of tableRows) {
      const tableName = tableMeta.TABLE_NAME;
      console.log(`📋 Backing up tabel: ${tableName}...`);

      const kolom = kolomPerTabel.get(tableName) || [];

      sqlContent += `-- --------------------------------------------------------\n`;
      sqlContent += `-- Tabel structure: ${tableName}\n`;
      sqlContent += `-- --------------------------------------------------------\n`;
      sqlContent += `DROP TABLE IF EXISTS \`${tableName}\`;\n\n`;

      const columnDefs = [];
      const pkColumns = [];
      for (const col of kolom) {
        const extra = String(col.EXTRA || '').toUpperCase();
        let columnDef = `  \`${col.COLUMN_NAME}\` ${col.COLUMN_TYPE}`;

        if (col.IS_NULLABLE === 'NO') {
          columnDef += ' NOT NULL';
        }

        // DEFAULT — information_schema mengembalikan nilai string.
        // CURRENT_TIMESTAMP ditulis TANPA kutip (perilaku lama yang membungkus
        // 'CURRENT_TIMESTAMP' dalam kutip menghasilkan SQL tidak valid).
        if (col.COLUMN_DEFAULT !== null && col.COLUMN_DEFAULT !== undefined) {
          const defVal = String(col.COLUMN_DEFAULT);
          if (/^CURRENT_TIMESTAMP(\(\))?$/i.test(defVal)) {
            columnDef += ' DEFAULT CURRENT_TIMESTAMP';
          } else if (/^-?\d+(\.\d+)?$/.test(defVal)) {
            columnDef += ` DEFAULT ${defVal}`;
          } else {
            columnDef += ` DEFAULT '${escapeString(defVal)}'`;
          }
        }
        // Catatan: DEFAULT berbentuk EKSPRESI (MySQL 8: COLUMN_DEFAULT NULL +
        // EXTRA 'DEFAULT_GENERATED') tidak direkonstruksi — tidak dipakai
        // skema aplikasi ini.

        if (extra.includes('AUTO_INCREMENT')) {
          columnDef += ' AUTO_INCREMENT';
        }
        if (extra.includes('ON UPDATE CURRENT_TIMESTAMP')) {
          columnDef += ' ON UPDATE CURRENT_TIMESTAMP';
        }

        columnDefs.push(columnDef);
        if (col.COLUMN_KEY === 'PRI') {
          pkColumns.push(col.COLUMN_NAME);
        }
      }

      // PRIMARY KEY (bisa komposit) — dipasang di CREATE TABLE,
      // sementara FK & index non-PRIMARY menyusul via ALTER di akhir file.
      if (pkColumns.length > 0) {
        columnDefs.push(`  PRIMARY KEY (${pkColumns.map((c) => `\`${c}\``).join(', ')})`);
      }

      const engine = tableMeta.ENGINE || 'InnoDB';
      const collation = tableMeta.TABLE_COLLATION || 'utf8mb4_unicode_ci';
      const charset = collation.split('_')[0] || 'utf8mb4';
      sqlContent += `CREATE TABLE \`${tableName}\` (\n`;
      sqlContent += columnDefs.join(',\n');
      sqlContent += `\n) ENGINE=${engine} DEFAULT CHARSET=${charset} COLLATE=${collation};\n\n`;

      // Backup data
      const [rows] = await sequelize.query(`SELECT * FROM \`${tableName}\``);

      if (rows.length > 0) {
        console.log(`   ↳ ${rows.length} rows`);

        sqlContent += `-- Data untuk tabel: ${tableName}\n`;

        const kolomNama = kolom.map((c) => c.COLUMN_NAME);
        sqlContent += `INSERT INTO \`${tableName}\` (${kolomNama.map((c) => `\`${c}\``).join(', ')}) VALUES\n`;

        const insertValues = rows.map((row) => {
          const values = kolomNama.map((c) => formatValue(row[c]));
          return `  (${values.join(', ')})`;
        });

        sqlContent += insertValues.join(',\n');
        sqlContent += `;\n\n`;
      }
    }

    // ── Pasang kembali FOREIGN KEY (setelah semua insert) ────────────────
    const fkCount = Array.from(fkPerTabel.values()).reduce((n, m) => n + m.size, 0);
    if (fkCount > 0) {
      sqlContent += `-- --------------------------------------------------------\n`;
      sqlContent += `-- Foreign keys (direkonstruksi dari information_schema)\n`;
      sqlContent += `-- --------------------------------------------------------\n`;
      for (const [tableName, perConstraint] of fkPerTabel) {
        for (const fk of perConstraint.values()) {
          sqlContent += `ALTER TABLE \`${tableName}\` ADD CONSTRAINT \`${fk.nama}\` FOREIGN KEY (${fk.kolom.map((k) => `\`${k}\``).join(', ')}) REFERENCES \`${fk.refTabel}\` (${fk.refKolom.map((k) => `\`${k}\``).join(', ')}) ON DELETE ${fk.onDelete} ON UPDATE ${fk.onUpdate};\n`;
        }
      }
      sqlContent += `\n`;
    }

    // ── Pasang kembali INDEX non-PRIMARY ──────────────────────────────────
    const idxCount = Array.from(idxPerTabel.values()).reduce((n, l) => n + l.length, 0);
    if (idxCount > 0) {
      sqlContent += `-- --------------------------------------------------------\n`;
      sqlContent += `-- Index non-PRIMARY (direkonstruksi dari information_schema)\n`;
      sqlContent += `-- --------------------------------------------------------\n`;
      for (const [tableName, daftar] of idxPerTabel) {
        for (const idx of daftar) {
          const tipe = idx.unik ? 'CREATE UNIQUE INDEX' : 'CREATE INDEX';
          sqlContent += `${tipe} \`${idx.nama}\` ON \`${tableName}\` (${idx.kolom.map((k) => `\`${k}\``).join(', ')});\n`;
        }
      }
      sqlContent += `\n`;
    }

    // Enable foreign key checks kembali
    sqlContent += `SET FOREIGN_KEY_CHECKS = 1;\n\n`;

    // Footer
    sqlContent += `-- ============================================================\n`;
    sqlContent += `-- Backup selesai (${tables.length} tabel, ${fkCount} FK, ${idxCount} index)\n`;
    sqlContent += `-- ============================================================\n`;

    // Tulis ke file
    fs.writeFileSync(outputFile, sqlContent, 'utf8');

    console.log('✅ Backup manual berhasil!');
    console.log(`   ↳ ${tables.length} tabel, ${fkCount} foreign key, ${idxCount} index`);

    await sequelize.close();

    return true;
  } catch (error) {
    console.error('❌ Error backup manual:', error);
    throw error;
  }
}

// Compress file dengan gzip
function compressFile(filePath) {
  return new Promise((resolve, reject) => {
    const zlib = require('zlib');
    const readStream = fs.createReadStream(filePath);
    const writeStream = fs.createWriteStream(`${filePath}.gz`);

    readStream.pipe(zlib.createGzip()).pipe(writeStream)
      .on('finish', () => {
        console.log(`✅ File dikompresi: ${path.basename(filePath)}.gz`);
        resolve();
      })
      .on('error', reject);
  });
}

// Hapus file backup lama (lebih dari 30 hari)
function cleanupOldBackups() {
  const files = fs.readdirSync(BACKUP_DIR);
  const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);

  let deletedCount = 0;

  for (const file of files) {
    if (!file.startsWith('backup_')) continue;

    const filePath = path.join(BACKUP_DIR, file);
    const stats = fs.statSync(filePath);

    if (stats.mtimeMs < thirtyDaysAgo) {
      fs.unlinkSync(filePath);
      deletedCount++;
      console.log(`🗑️ Dihapus backup lama: ${file}`);
    }
  }

  if (deletedCount > 0) {
    console.log(`✅ Dibersihkan ${deletedCount} file backup lama`);
  }
}

// Main function
async function main() {
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║     BACKUP DATABASE TPQ Futuhil Hidayah Wal Hikmah    ║');
  console.log('╚════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📁 Database: ${config.database}`);
  console.log(`🖥️ Host: ${config.host}:${config.port}`);
  console.log(`👤 User: ${config.user}`);
  console.log('');

  const filename = generateFilename();
  const outputFile = path.join(BACKUP_DIR, filename);

  console.log(`📝 File backup: ${filename}`);
  console.log('');

  try {
    // Coba backup dengan mysqldump
    const usedDump = await backupWithDump(outputFile);

    // Jika mysqldump gagal/tidak tersedia, gunakan backup manual
    if (!usedDump) {
      await backupManual(outputFile);
    }

    // Get file size
    const stats = fs.statSync(outputFile);
    const fileSize = (stats.size / 1024 / 1024).toFixed(2);
    console.log(`📦 Ukuran file: ${fileSize} MB`);

    // Compress file
    console.log('');
    console.log('🔄 Mengompresi file...');
    await compressFile(outputFile);

    // Cleanup old backups
    console.log('');
    console.log('🧹 Membersihkan backup lama...');
    cleanupOldBackups();

    console.log('');
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║                    ✅ BACKUP SELESAI                   ║');
    console.log('╚════════════════════════════════════════════════════════╝');
    console.log('');
    console.log(`📂 Lokasi backup: ${BACKUP_DIR}`);
    console.log(`📄 File: ${filename}.gz`);
    console.log('');

    process.exit(0);
  } catch (error) {
    console.error('');
    console.error('╔════════════════════════════════════════════════════════╗');
    console.error('║                    ❌ BACKUP GAGAL                     ║');
    console.error('╚════════════════════════════════════════════════════════╝');
    console.error('');
    console.error('Error:', error.message);
    console.error('');
    console.error('Stack trace:');
    console.error(error.stack);
    console.error('');
    process.exit(1);
  }
}

// Run
main();
