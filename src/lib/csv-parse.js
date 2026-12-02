// ============================================================
// Parser CSV kecil TANPA dependency eksternal.
//
// Dipakai fitur Impor Data Historis (TPQ lama yang berpindah ke
// sistem ini membawa data dalam bentuk CSV/Excel yang diekspor).
//
// Kemampuan:
//  - Deteksi delimiter otomatis (`,` vs `;`) dari baris pertama
//    non-kosong yang bukan komentar (dihitung di luar tanda kutip).
//  - Buang BOM UTF-8 di awal berkas.
//  - Field berkutip `"..."` dengan escape `""` → satu tanda kutip.
//  - Akhir baris CRLF, LF, maupun CR tunggal.
//  - Lewati baris kosong dan baris komentar yang diawali `#`.
//  - Baris pertama non-komentar = header WAJIB; nama kolom
//    dinormalisasi (trim → lowercase → spasi/dash jadi underscore)
//    supaya "Nama Lengkap", "nama-lengkap", dan "nama_lengkap"
//    diperlakukan sama.
//  - Setiap baris data membawa `baris` = nomor baris ASLI berkas
//    (mulai 1, header ikut dihitung) sehingga pesan error bisa
//    menunjuk "baris 5" persis seperti yang dilihat admin di editor.
// ============================================================

const BOM_UTF8 = '﻿';

function stripBom(text) {
  return text.startsWith(BOM_UTF8) ? text.slice(BOM_UTF8.length) : text;
}

// Normalisasi nama kolom header: trim, lowercase, spasi/dash → underscore
function normalizeHeaderName(name) {
  return String(name === undefined || name === null ? '' : name)
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

// Hitung jumlah koma vs titik-koma DI LUAR kutipan pada satu baris,
// untuk mendeteksi delimiter dipakai berkas ini.
function hitungPemisah(line) {
  let koma = 0;
  let titikKoma = 0;
  let dalamKutip = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      dalamKutip = !dalamKutip;
    } else if (!dalamKutip) {
      if (ch === ',') koma += 1;
      else if (ch === ';') titikKoma += 1;
    }
  }
  return { koma, titikKoma };
}

// Deteksi delimiter dari baris pertama non-kosong yang bukan komentar.
// Default koma bila tidak ada baris demikian atau tidak ada pemisah.
function deteksiDelimiter(teks) {
  const barisList = teks.split(/\r\n|\n|\r/);
  for (const mentah of barisList) {
    const baris = mentah.trim();
    if (!baris || baris.startsWith('#')) continue;
    const { koma, titikKoma } = hitungPemisah(baris);
    if (titikKoma > koma) return ';';
    return ',';
  }
  return ',';
}

// Rangkai data kolom header → nilai field baris data.
// Kolom yang tidak ada di baris (baris lebih pendek dari header)
// diisi string kosong; kolom duplikat di header, yang terakhir menang.
function bangunDataBaris(header, fields) {
  const data = {};
  for (let i = 0; i < header.length; i++) {
    data[header[i]] = i < fields.length ? fields[i] : '';
  }
  return data;
}

/**
 * Parse teks CSV menjadi header + baris-baris data.
 *
 * @param {string} text - isi berkas CSV mentah
 * @returns {{ header: string[], rows: { baris: number, data: Record<string,string> }[] }}
 *          `header` kosong bila teks tidak memiliki baris header sama sekali.
 */
export function parseCsv(text) {
  const sumber = stripBom(String(text === undefined || text === null ? '' : text));
  const delimiter = deteksiDelimiter(sumber);

  const header = [];
  const rows = [];

  let fields = [];
  let field = '';
  let fieldDimulai = false; // field saat ini sudah menerima karakter apa pun
  let dalamKutip = false;
  let nomorBaris = 1; // baris fisik yang sedang dibaca (mulai 1)
  let barisRecord = 1; // baris fisik tempat record saat ini dimulai

  const selesaikanField = () => {
    fields.push(field);
    field = '';
    fieldDimulai = false;
  };

  const selesaikanRecord = () => {
    selesaikanField();

    // Lewati baris kosong (semua field kosong — termasuk baris "\n" dan ",,")
    const kosongSemua = fields.every((f) => f.trim() === '');
    // Lewati baris komentar (diawali '#')
    const komentar = fields[0].startsWith('#');

    if (!kosongSemua && !komentar) {
      if (header.length === 0) {
        // Baris pertama non-komentar = header
        for (const nama of fields) {
          header.push(normalizeHeaderName(nama));
        }
      } else {
        rows.push({
          baris: barisRecord,
          data: bangunDataBaris(header, fields),
        });
      }
    }

    fields = [];
  };

  for (let i = 0; i < sumber.length; i++) {
    const ch = sumber[i];

    if (dalamKutip) {
      if (ch === '"') {
        if (sumber[i + 1] === '"') {
          // Escape "" → satu tanda kutip literal
          field += '"';
          i += 1;
        } else {
          dalamKutip = false;
        }
      } else if (ch === '\n' || ch === '\r') {
        // Baris baru DI DALAM kutipan: tetap bagian dari field, tetapi
        // tetap dihitung sebagai baris fisik supaya nomor baris record
        // berikutnya tetap menunjuk baris yang benar di berkas asli.
        if (ch === '\r' && sumber[i + 1] === '\n') {
          field += ch + sumber[i + 1];
          i += 1;
        } else {
          field += ch;
        }
        nomorBaris += 1;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && !fieldDimulai) {
      // Tanda kutip di awal field → mulai mode terkutip
      dalamKutip = true;
      fieldDimulai = true;
      continue;
    }

    if (ch === delimiter) {
      selesaikanField();
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && sumber[i + 1] === '\n') {
        i += 1; // CRLF — konsumsi keduanya dalam satu record
      }
      selesaikanRecord();
      nomorBaris += 1;
      barisRecord = nomorBaris;
      continue;
    }

    field += ch;
    fieldDimulai = true;
  }

  // Record terakhir (berkas tanpa newline di akhir)
  if (field !== '' || fields.length > 0 || fieldDimulai) {
    selesaikanRecord();
  }

  return { header, rows };
}

/**
 * Hash string sederhana FNV-1a 32-bit — ringan & tanpa dependency,
 * dipakai sebagai sidik jari isi CSV pada payload idempotency
 * (CSV besar tidak perlu disalin utuh ke payload guard).
 *
 * @param {string} text
 * @returns {string} hash heksadesimal 8 karakter
 */
export function hashString(text) {
  const nilai = String(text === undefined || text === null ? '' : text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < nilai.length; i++) {
    hash ^= nilai.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
