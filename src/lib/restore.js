/**
 * Script Restore Database TPQ Futuhil Hidayah Wal Hikmah
 * Merestore database dari file backup SQL
 *
 * Penggunaan:
 *   npm run db:restore
 *   node src/lib/restore.js
 *   node src/lib/restore.js backup_tpq_futuhil_hidayah_2026-03-15T10-30-00.sql
 *   node src/lib/restore.js backup_tpq_futuhil_hidayah_2026-03-15T10-30-00.sql.gz (compressed)
 *
 * Catatan keamanan:
 *   - Password database TIDAK PERNAH dicetak ke console maupun diletakkan di
 *     command line; dikirim ke klien mysql melalui environment variable MYSQL_PWD.
 *   - Semua argumen klien mysql dikirim sebagai array (spawn), bebas risiko
 *     shell injection.
 *
 * Catatan restore manual:
 *   - SEMUA statement dieksekusi dalam SATU transaksi Sequelize; bila ada
 *     error → rollback total + process.exit(1) (fail-closed, bukan lanjut-saat-error).
 *   - Pemecah statement (parser kecil) menghormati isi kutip '...'/"..."/`...`
 *     serta komentar baris (-- dan #) dan komentar blok, sehingga karakter
 *     ';' di dalam data tidak salah memecah statement.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const readline = require('readline');
const dotenv = require('dotenv');
const zlib = require('zlib');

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

// Interface untuk input user
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

// Prompt untuk konfirmasi
function prompt(question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer.toLowerCase().trim());
    });
  });
}

// Dapatkan daftar file backup
function getBackupFiles() {
  if (!fs.existsSync(BACKUP_DIR)) {
    console.log('❌ Folder backup tidak ditemukan!');
    return [];
  }

  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('backup_') && (f.endsWith('.sql') || f.endsWith('.sql.gz')))
    .sort()
    .reverse();

  return files;
}

// Decompress file gzip
function decompressFile(filePath) {
  return new Promise((resolve, reject) => {
    if (!filePath.endsWith('.gz')) {
      resolve(filePath);
      return;
    }

    console.log('🔄 Decompressing file...');
    const readStream = fs.createReadStream(filePath);
    const outputPath = filePath.slice(0, -3); // Remove .gz
    const writeStream = fs.createWriteStream(outputPath);

    readStream.pipe(zlib.createGunzip()).pipe(writeStream)
      .on('finish', () => {
        console.log(`✅ File didecompress: ${path.basename(outputPath)}`);
        resolve(outputPath);
      })
      .on('error', reject);
  });
}

/**
 * Parser kecil untuk memecah file SQL menjadi daftar statement.
 * - Hanya memecah pada ';' yang berada DI LUAR kutip '...' / "..." / `...`.
 * - Backslash escape dan kutip ganda ('' / "") di dalam string diperhitungkan.
 * - Melewati komentar baris (diawali -- atau #) serta komentar blok.
 * - Komentar kondisional MySQL (pembuka slash-bintang-seru + nomor versi,
 *   ditutup bintang-slash) diperlakukan sebagai SQL sesuai perilaku klien
 *   mysql asli: penanda versi dan pembungkus komentarnya dibuang, isinya
 *   dipertahankan.
 */
function parseSqlStatements(sqlContent) {
  const statements = [];
  let current = '';
  let inSingle = false;   // di dalam string '...'
  let inDouble = false;   // di dalam string "..."
  let inBacktick = false; // di dalam identifier `...`
  let inLineComment = false;
  let inBlockComment = false;
  let inCondComment = false; // di dalam /*!NNNNN ... */

  const len = sqlContent.length;
  let i = 0;

  while (i < len) {
    const ch = sqlContent[i];

    // Komentar baris: buang sampai newline
    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      i++;
      continue;
    }

    // Komentar blok biasa: buang sampai penutup */
    if (inBlockComment) {
      if (ch === '*' && sqlContent[i + 1] === '/') {
        inBlockComment = false;
        i += 2;
        current += ' ';
      } else {
        i++;
      }
      continue;
    }

    // Komentar kondisional /*!NNN ... */ : isinya dipertahankan sebagai SQL
    if (inCondComment) {
      if (ch === '*' && sqlContent[i + 1] === '/') {
        inCondComment = false;
        i += 2;
        current += ' ';
      } else {
        current += ch;
        i++;
      }
      continue;
    }

    // Di dalam string '...' atau "..." — semua karakter dianggap literal
    if (inSingle || inDouble) {
      current += ch;
      if (ch === '\\') {
        // escape backslash: sertakan karakter berikutnya apa adanya
        if (i + 1 < len) {
          current += sqlContent[i + 1];
        }
        i += 2;
        continue;
      }
      const quote = inSingle ? "'" : '"';
      if (ch === quote) {
        if (sqlContent[i + 1] === quote) {
          // kutip ganda ('' atau "") = kutip yang ter-escape, tetap di dalam string
          current += sqlContent[i + 1];
          i += 2;
          continue;
        }
        if (inSingle) inSingle = false;
        else inDouble = false;
      }
      i++;
      continue;
    }

    // Di dalam identifier `...`
    if (inBacktick) {
      current += ch;
      if (ch === '`') {
        if (sqlContent[i + 1] === '`') {
          // backtick ganda = backtick ter-escape
          current += sqlContent[i + 1];
          i += 2;
          continue;
        }
        inBacktick = false;
      }
      i++;
      continue;
    }

    // Pembuka string / identifier
    if (ch === "'") { inSingle = true; current += ch; i++; continue; }
    if (ch === '"') { inDouble = true; current += ch; i++; continue; }
    if (ch === '`') { inBacktick = true; current += ch; i++; continue; }

    // Komentar baris: '--' diikuti whitespace (aturan MySQL) atau '#'
    if (ch === '-' && sqlContent[i + 1] === '-'
        && (sqlContent[i + 2] === undefined || /\s/.test(sqlContent[i + 2]))) {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '#') {
      inLineComment = true;
      i++;
      continue;
    }

    // Komentar blok: /* ... */ (biasa) atau /*!NNNNN ... */ (kondisional)
    if (ch === '/' && sqlContent[i + 1] === '*') {
      if (sqlContent[i + 2] === '!') {
        // buang pembuka '!NNNNN', pertahankan isi sebagai SQL
        i += 3;
        while (i < len && sqlContent[i] >= '0' && sqlContent[i] <= '9') i++;
        inCondComment = true;
      } else {
        inBlockComment = true;
        i += 2;
      }
      continue;
    }

    // Terminator statement — hanya di luar kutip & komentar
    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) statements.push(trimmed);
      current = '';
      i++;
      continue;
    }

    current += ch;
    i++;
  }

  // Statement terakhir tanpa ';' di akhir file
  const trimmed = current.trim();
  if (trimmed.length > 0) statements.push(trimmed);

  return statements;
}

// Restore dengan mysql command
function restoreWithMysql(inputFile) {
  return new Promise((resolve, reject) => {
    // Argumen dikirim sebagai ARRAY — bebas injeksi shell, tidak perlu
    // escaping untuk host/user/database berkarakter spesial.
    const args = [
      '-h', config.host,
      '-P', String(config.port),
      '-u', config.user,
      ...(config.ssl ? ['--ssl-mode=REQUIRED'] : []),
      config.database,
    ];

    // Password dikirim via env MYSQL_PWD (dibaca otomatis oleh klien mysql),
    // TIDAK lewat flag -p<password> dan TIDAK dicetak ke console.
    const env = { ...process.env, MYSQL_PWD: config.password || '' };

    console.log('🔄 Menggunakan mysql command...');
    // Log command TANPA password — aman untuk audit/log
    console.log(`📝 Command: mysql ${args.join(' ')} < "${inputFile}" (password dikirim via env MYSQL_PWD)`);

    const child = spawn('mysql', args, { env });
    const input = fs.createReadStream(inputFile);

    let stderr = '';
    let selesai = false; // pengaman agar promise hanya diselesaikan sekali

    const gagal = (err) => {
      if (selesai) return;
      selesai = true;
      reject(err);
    };

    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

    input.on('error', gagal);
    child.on('error', gagal);

    child.stdin.on('error', (err) => {
      // EPIPE: proses mysql mati duluan — biarkan event 'close' yang menentukan hasil
      if (err.code !== 'EPIPE') gagal(err);
    });

    input.pipe(child.stdin);

    child.on('close', (code) => {
      if (selesai) return;
      selesai = true;
      if (code === 0) {
        console.log('✅ mysql restore berhasil!');
        resolve(true);
      } else {
        reject(new Error(`mysql error (exit ${code}): ${stderr || 'unknown error'}`));
      }
    });
  });
}

// Restore manual menggunakan Sequelize
async function restoreManual(sqlFile) {
  console.log('🔄 Memulai restore manual...');

  const sequelize = require('./db');

  try {
    await sequelize.authenticate();
    console.log('✅ Koneksi database berhasil!');

    // Baca file SQL
    const sqlContent = fs.readFileSync(sqlFile, 'utf8');

    // Pisahkan statements dengan parser aman (menghormati kutip & komentar)
    const statements = parseSqlStatements(sqlContent);

    console.log(`📊 Ditemukan ${statements.length} statements SQL`);
    console.log('');

    let successCount = 0;

    // SEMUA statement dieksekusi dalam SATU transaksi:
    // bila ada satu saja error → rollback total + process.exit(1) (fail-closed),
    // TIDAK melanjutkan statement berikutnya seperti perilaku lama.
    // CATATAN: MySQL melakukan implicit-commit untuk DDL (DROP/CREATE/ALTER)
    // sehingga bagian DDL tidak bisa di-rollback; namun seluruh DML (INSERT)
    // tetap atomik dan proses tetap gagal total pada error pertama.
    await sequelize.transaction(async (t) => {
      for (let idx = 0; idx < statements.length; idx++) {
        await sequelize.query(statements[idx], { transaction: t });
        successCount++;

        // Progress setiap 10 statements
        if ((idx + 1) % 10 === 0) {
          console.log(`   Progress: ${idx + 1}/${statements.length} statements...`);
        }
      }
    });

    console.log('');
    console.log(`✅ Restore selesai: ${successCount} statement berhasil dieksekusi (transaksi di-commit)`);

    // Verifikasi ringan pasca-restore: hitung tabel hasil restore
    const [hasilTabel] = await sequelize.query(
      `SELECT COUNT(*) AS jumlah
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`
    );
    console.log(`🔎 Verifikasi: ${hasilTabel[0].jumlah} tabel kini ada di database "${config.database}"`);

    await sequelize.close();

    return true;
  } catch (error) {
    console.error('');
    console.error('❌ Error restore manual — seluruh transaksi di-ROLLBACK (fail-closed):', error.message);
    console.error('');
    console.error(error.stack);
    try { await sequelize.close(); } catch { /* abaikan error saat menutup koneksi */ }
    process.exit(1);
  }
}

// Validasi file SQL
function validateSqlFile(filePath) {
  console.log('🔍 Memvalidasi file SQL...');

  const content = fs.readFileSync(filePath, 'utf8');

  // Check jika file kosong
  if (content.length === 0) {
    throw new Error('File SQL kosong!');
  }

  // Check jika file berisi SQL yang valid
  const hasCreateTable = content.includes('CREATE TABLE');
  const hasInsert = content.includes('INSERT INTO');
  const hasDropTable = content.includes('DROP TABLE');

  console.log(`   DROP TABLE: ${hasDropTable ? '✅' : '❌'}`);
  console.log(`   CREATE TABLE: ${hasCreateTable ? '✅' : '❌'}`);
  console.log(`   INSERT INTO: ${hasInsert ? '✅' : '❌'}`);

  if (!hasCreateTable && !hasInsert) {
    throw new Error('File SQL tidak berisi CREATE TABLE atau INSERT INTO!');
  }

  // Estimate jumlah data
  const insertCount = (content.match(/INSERT INTO/g) || []).length;
  console.log(`   Estimasi tabel: ${insertCount} tabel`);

  return true;
}

// Verifikasi ringan isi file backup (dipanggil setelah restore sukses)
function verifikasiRinganFile(sqlFile) {
  const content = fs.readFileSync(sqlFile, 'utf8');
  const jumlahCreate = (content.match(/CREATE TABLE/g) || []).length;
  const jumlahInsert = (content.match(/INSERT INTO/g) || []).length;
  console.log('🔎 Ringkasan isi file backup:');
  console.log(`   CREATE TABLE: ${jumlahCreate}`);
  console.log(`   INSERT INTO : ${jumlahInsert}`);
}

// Main function
async function main() {
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║    RESTORE DATABASE TPQ Futuhil Hidayah Wal Hikmah    ║');
  console.log('╚════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📁 Database: ${config.database}`);
  console.log(`🖥️ Host: ${config.host}:${config.port}`);
  console.log(`👤 User: ${config.user}`);
  console.log('');

  // Check argument command line
  let backupFile = process.argv[2];

  // Jika tidak ada argument, tampilkan daftar backup
  if (!backupFile) {
    const files = getBackupFiles();

    if (files.length === 0) {
      console.log('❌ Tidak ada file backup ditemukan!');
      console.log('');
      console.log('Letakkan file backup di folder:');
      console.log(`   ${BACKUP_DIR}`);
      console.log('');
      console.log('Format file: backup_tpq_futuhil_hidayah_YYYY-MM-DDTHH-MM-SS.sql');
      console.log('');
      process.exit(1);
    }

    console.log('📂 Daftar file backup tersedia:');
    console.log('');

    files.forEach((file, index) => {
      const filePath = path.join(BACKUP_DIR, file);
      const stats = fs.statSync(filePath);
      const fileSize = (stats.size / 1024 / 1024).toFixed(2);
      const date = stats.mtime.toLocaleString('id-ID');

      console.log(`   ${index + 1}. ${file}`);
      console.log(`      Ukuran: ${fileSize} MB | Tanggal: ${date}`);
      console.log('');
    });

    // Prompt user untuk memilih
    console.log('Pilih nomor backup yang akan direstore (atau ketik nama file):');
    const answer = await prompt('> ');

    if (!answer) {
      console.log('❌ Restore dibatalkan');
      process.exit(1);
    }

    // Check jika input adalah nomor
    const num = parseInt(answer);
    if (!isNaN(num) && num >= 1 && num <= files.length) {
      backupFile = files[num - 1];
    } else {
      backupFile = answer;
    }
  }

  // Resolve path file
  let filePath = path.join(BACKUP_DIR, backupFile);

  if (!fs.existsSync(filePath)) {
    // Coba cari di current directory
    if (fs.existsSync(backupFile)) {
      filePath = path.resolve(backupFile);
    } else {
      console.log(`❌ File tidak ditemukan: ${backupFile}`);
      process.exit(1);
    }
  }

  console.log(`📄 File backup: ${path.basename(filePath)}`);
  console.log('');

  // Decompress jika file .gz
  if (filePath.endsWith('.gz')) {
    filePath = await decompressFile(filePath);
  }

  // Validasi file
  try {
    validateSqlFile(filePath);
  } catch (error) {
    console.log(`❌ Validasi gagal: ${error.message}`);
    process.exit(1);
  }

  console.log('');
  console.log('⚠️  PERINGATAN PENTING! ⚠️');
  console.log('');
  console.log('   Restore akan:');
  console.log('   1. DROP semua tabel yang ada');
  console.log('   2. CREATE tabel baru');
  console.log('   3. INSERT semua data dari backup');
  console.log('');
  console.log('   ⚠️  SEMUA DATA SEKARANG AKAN HILANG!');
  console.log('');
  console.log('   Pastikan Anda sudah backup data terbaru sebelum restore!');
  console.log('');

  const confirm = await prompt('   Apakah Anda yakin ingin melanjutkan? (ketik "YA" untuk konfirmasi): ');

  if (confirm !== 'ya') {
    console.log('');
    console.log('❌ Restore dibatalkan');
    console.log('');
    process.exit(0);
  }

  console.log('');
  console.log('🔄 Memulai restore...');
  console.log('');

  try {
    // Coba restore dengan mysql command
    try {
      await restoreWithMysql(filePath);
    } catch (mysqlError) {
      console.log('⚠️ mysql command tidak tersedia/gagal, menggunakan restore manual...');
      console.log('');
      await restoreManual(filePath);
    }

    // Verifikasi ringan isi file (ringkasan pasca-restore)
    verifikasiRinganFile(filePath);

    console.log('');
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║                   ✅ RESTORE SELESAI                   ║');
    console.log('╚════════════════════════════════════════════════════════╝');
    console.log('');
    console.log('📊 Silakan restart aplikasi untuk melihat perubahan.');
    console.log('');

    // Cleanup file decompressed jika perlu
    if (process.argv[2]?.endsWith('.gz') && fs.existsSync(filePath)) {
      const cleanup = await prompt('🗑️ Hapus file yang sudah didecompress? (y/n): ');
      if (cleanup === 'y') {
        fs.unlinkSync(filePath);
        console.log(`✅ File didecompress dihapus: ${path.basename(filePath)}`);
      }
    }

    process.exit(0);
  } catch (error) {
    console.log('');
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║                   ❌ RESTORE GAGAL                     ║');
    console.log('╚════════════════════════════════════════════════════════╝');
    console.log('');
    console.log('Error:', error.message);
    console.log('');
    console.log('Stack trace:');
    console.log(error.stack);
    console.log('');
    process.exit(1);
  } finally {
    rl.close();
  }
}

// Run
main();
