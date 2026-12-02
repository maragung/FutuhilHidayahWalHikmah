// ============================================================
// Ledger kas — jurnal berantai dengan saldo_berjalan per baris.
//
// Semua penulisan jurnal WAJIB melalui modul ini supaya:
//  1. Baris jurnal terakhir di-lock (findOne order id DESC +
//     LOCK.UPDATE di dalam transaksi) → penulisan saldo berjalan
//     serial, tidak ada race condition.
//  2. Setiap baris menyimpan tautan sumber (source_table,
//     source_id, entry_type) → penyesuaian/pembatalan kas
//     dihitung dari entri jurnal yang benar-benar ada, bukan dari
//     nominal tabel transaksi (yang bisa jadi berubah/usang).
//
// Bentuk entri:
//  - ORIGINAL  : pencatatan pertama saat transaksi dibuat
//  - ADJUSTMENT: penyesuaian delta (ubah nominal / status kas)
//  - REVERSAL  : pembatalan (kebalikan tiap entri sumber)
// ============================================================
import { Op } from 'sequelize';
import { JurnalKas } from './models';

// Jenis entri ledger
export const ENTRY_TYPES = {
  ORIGINAL: 'ORIGINAL',
  ADJUSTMENT: 'ADJUSTMENT',
  REVERSAL: 'REVERSAL',
};

// Nama tabel sumber yang dikenal ledger
export const SOURCE_TABLES = {
  PENGGELUARAN: 'pengeluaran',
  PEMBAYARAN_SPP: 'pembayaran_spp',
  INFAK_SEDEKAH: 'infak_sedekah',
  PEMBAYARAN_LAIN: 'pembayaran_lain',
};

// Referensi pendek & stabil: tidak bergantung pada format kode invoice
// (yang bisa berubah panjang/format), hanya pada tautan tabel + id.
// Contoh: 'pengeluaran-12', 'ADJUSTMENT-pengeluaran-12', 'REVERSAL-infak_sedekah-7'
function buildReferensiKode(entryType, sourceTable, sourceId) {
  const prefix = entryType === ENTRY_TYPES.ORIGINAL ? '' : `${entryType}-`;
  return `${prefix}${sourceTable}-${sourceId}`;
}

/**
 * Tulis satu baris jurnal kas (dipanggil DI DALAM transaksi).
 *
 * @param {Transaction} t - transaksi sequelize aktif
 * @param {object} params
 * @param {string} params.sourceTable - nama tabel sumber (mis. 'pengeluaran')
 * @param {number} params.sourceId - id baris tabel sumber
 * @param {string} [params.entryType] - salah satu ENTRY_TYPES (default ORIGINAL)
 * @param {'Masuk'|'Keluar'} params.jenis - arah kas
 * @param {number} params.nominal - rupiah bulat positif
 * @param {Date} params.tglEkonomi - tanggal ekonomi (periode transaksi)
 * @param {string} [params.keterangan]
 * @param {number} params.adminId
 * @returns {Promise<JurnalKas>} instance baris jurnal yang dibuat
 */
export async function postJournal(t, {
  sourceTable,
  sourceId,
  entryType,
  jenis,
  nominal,
  tglEkonomi,
  keterangan,
  adminId,
}) {
  // Validasi keras: nominal harus bilangan bulat rupiah positif
  if (!Number.isInteger(nominal) || nominal <= 0) {
    throw new Error(`Nominal jurnal tidak valid (${nominal}): harus bilangan bulat positif`);
  }
  if (jenis !== 'Masuk' && jenis !== 'Keluar') {
    throw new Error(`Jenis jurnal tidak valid: ${jenis}`);
  }
  if (!t) {
    throw new Error('postJournal wajib dipanggil di dalam transaksi');
  }

  const type = entryType || ENTRY_TYPES.ORIGINAL;

  // Kunci baris terakhir supaya saldo berjalan ditulis secara serial
  const lastJurnal = await JurnalKas.findOne({
    order: [['id', 'DESC']],
    transaction: t,
    lock: t.LOCK.UPDATE,
  });

  const saldoAwal = lastJurnal ? Number(lastJurnal.saldo_berjalan) : 0;
  const saldoBerjalan = jenis === 'Masuk' ? saldoAwal + nominal : saldoAwal - nominal;

  return JurnalKas.create({
    // Kolom lama tetap diisi
    tgl_transaksi: tglEkonomi,      // tanggal ekonomi (periode transaksi)
    tanggal_aksi: new Date(),       // waktu entri benar-benar dicatat
    jenis,
    nominal,
    referensi_kode: buildReferensiKode(type, sourceTable, sourceId),
    keterangan: keterangan || null,
    saldo_berjalan: saldoBerjalan,
    admin_id: adminId,
    // Kolom tautan sumber (baru)
    source_table: sourceTable,
    source_id: sourceId,
    entry_type: type,
  }, { transaction: t });
}

/**
 * Ambil semua entri NON-REVERSAL milik sebuah sumber (ORIGINAL + ADJUSTMENT),
 * urut dari yang paling lama. Entri REVERSAL tidak dikembalikan karena bukan
 * "kewajiban kas aktif" yang perlu dibalikkan lagi.
 */
export async function getEntriesForSource(t, { sourceTable, sourceId }) {
  return JurnalKas.findAll({
    where: {
      source_table: sourceTable,
      source_id: sourceId,
      entry_type: { [Op.ne]: ENTRY_TYPES.REVERSAL },
    },
    order: [['id', 'ASC']],
    transaction: t,
  });
}

/**
 * Catat penyesuaian delta kas untuk sebuah sumber (entryType ADJUSTMENT).
 * delta > 0 → kas Masuk, delta < 0 → kas Keluar, delta = 0 → tidak ada entri.
 *
 * @returns {Promise<JurnalKas|null>} entri penyesuaian, atau null bila delta 0.
 */
export async function adjustSource(t, {
  sourceTable,
  sourceId,
  delta,
  tglEkonomi,
  keterangan,
  adminId,
}) {
  const deltaNum = Number(delta);
  // Tidak ada perubahan (atau bukan angka) → tidak ada entri
  if (!Number.isFinite(deltaNum) || deltaNum === 0) {
    return null;
  }

  return postJournal(t, {
    sourceTable,
    sourceId,
    entryType: ENTRY_TYPES.ADJUSTMENT,
    jenis: deltaNum > 0 ? 'Masuk' : 'Keluar',
    nominal: Math.abs(deltaNum),
    tglEkonomi,
    keterangan,
    adminId,
  });
}

/**
 * Balikkan SEMUA entri non-REVERSAL (ORIGINAL + ADJUSTMENT) milik sebuah sumber:
 * untuk tiap entri dibuat REVERSAL dengan jenis berlawanan dan nominal yang
 * sama dengan entri tersebut, bertanggal ekonomi entri itu.
 *
 * Bila sumber tidak memiliki entri apa pun (transaksi tidak pernah masuk kas,
 * mis. SPP belum_lunas atau pembayaran kegiatan non-gabung) → TIDAK membuat
 * apa pun dan mengembalikan null.
 *
 * @returns {Promise<number|null>} jumlah entri reversal yang dibuat, atau null.
 */
export async function reverseAllForSource(t, {
  sourceTable,
  sourceId,
  keterangan,
  adminId,
}) {
  const entries = await getEntriesForSource(t, { sourceTable, sourceId });
  if (!entries || entries.length === 0) {
    // Transaksi tidak pernah masuk kas — jangan buat apa pun
    return null;
  }

  for (const entry of entries) {
    await postJournal(t, {
      sourceTable,
      sourceId,
      entryType: ENTRY_TYPES.REVERSAL,
      jenis: entry.jenis === 'Masuk' ? 'Keluar' : 'Masuk',
      nominal: Number(entry.nominal),
      tglEkonomi: entry.tgl_transaksi,
      keterangan: keterangan ? `${keterangan} (entri #${entry.id})` : `Pembatalan entri #${entry.id}`,
      adminId,
    });
  }

  return entries.length;
}

// ── Pembalikan baris jurnal LEGACY (pra-ledger) ────────────────
// Nama "tabel sumber" virtual untuk menandai REVERSAL hasil cleanup:
// sumbernya bukan tabel transaksi nyata (pengeluaran/dsb.), melainkan
// baris jurnal legacy itu sendiri. Dipakai supaya pembalikan
//  (a) tidak bertabrakan dengan tautan sumber transaksi mana pun, dan
//  (b) BISA dideteksi ulang → cleanup jurnal bersifat idempoten
//      (baris yang sama tidak dibalikkan dua kali).
export const LEGACY_SOURCE_TABLE = 'legacy_jurnal';

// ── Saldo awal pembukuan (opening balance) ─────────────────────
// Nama "tabel sumber" virtual untuk entri saldo awal pembukuan
// (pola sama seperti LEGACY_SOURCE_TABLE di atas): sumbernya BUKAN
// tabel transaksi nyata (pengeluaran/pembayaran_spp/infak_sedekah/
// pembayaran_lain), melainkan aksi satu kali "buka pembukuan". Dipakai
// supaya entri saldo awal:
//  (a) tidak bertabrakan dengan tautan sumber transaksi mana pun, dan
//  (b) BISA dideteksi ulang (GET/PUT /api/saldo-awal mencari baris
//      dengan source_table='saldo_awal') → idempoten + auditable.
// source_id entri saldo awal SELALU 0 — bukan id baris mana pun, hanya
// penanda (satu pembukuan punya paling banyak satu entri ORIGINAL aktif).
// Sengaja TIDAK dimasukkan ke SOURCE_TABLES: konstanta itu khusus tabel
// transaksi nyata yang punya baris sumber.
export const SALDO_AWAL_SOURCE_TABLE = 'saldo_awal';

/**
 * Balikkan SATU baris jurnal LEGACY (pra-ledger: referensi_kode gaya lama
 * seperti 'ADJ-<kode>', tanpa tautan source_table/source_id yang andal)
 * dengan memposting entri REVERSAL lawannya melalui ledger.
 *
 * Baris legacy TIDAK dihapus — menghapus baris akan memutus rantai
 * saldo_berjalan. Sebagai gantinya diposting entri REVERSAL dengan jenis
 * berlawanan + nominal sama (efek saldo bersih nol), tglEkonomi mengikuti
 * tanggal baris legacy, dan sumber virtual ('legacy_jurnal', id baris)
 * sebagai penanda idempotensi.
 *
 * @param {Transaction} t - transaksi sequelize aktif
 * @param {object} params
 * @param {object} params.legacyJurnal - baris jurnal legacy (instance atau
 *        objek ber-field id, jenis, nominal, tgl_transaksi, referensi_kode)
 * @param {string} [params.keterangan] - catatan aksi (mis. alasan cleanup)
 * @param {number} params.adminId
 * @returns {Promise<JurnalKas>} entri REVERSAL yang dibuat
 */
export async function reverseLegacyEntry(t, { legacyJurnal, keterangan, adminId }) {
  if (!legacyJurnal || !legacyJurnal.id) {
    throw new Error('reverseLegacyEntry: baris jurnal legacy wajib diisi (dengan id)');
  }

  const nominal = Number(legacyJurnal.nominal);
  if (!Number.isInteger(nominal) || nominal <= 0) {
    throw new Error(
      `Nominal baris jurnal legacy #${legacyJurnal.id} tidak valid (${legacyJurnal.nominal}): ` +
        'harus bilangan bulat rupiah positif'
    );
  }

  // Keterangan dirangkai agar jejak audit jelas: entri legacy mana yang
  // dibatalkan + referensi lamanya (dipotong aman ke batas kolom 255).
  const keteranganFinal = (
    `${keterangan || 'Pembatalan jurnal legacy'} — pembatalan entri #${legacyJurnal.id}` +
    ` (${legacyJurnal.referensi_kode || 'tanpa referensi'})`
  ).slice(0, 255);

  return postJournal(t, {
    // Sumber virtual → referensi_kode 'REVERSAL-legacy_jurnal-<id>' dan
    // penanda idempotensi (source_table='legacy_jurnal', source_id=<id>).
    sourceTable: LEGACY_SOURCE_TABLE,
    sourceId: Number(legacyJurnal.id),
    entryType: ENTRY_TYPES.REVERSAL,
    jenis: legacyJurnal.jenis === 'Masuk' ? 'Keluar' : 'Masuk',
    nominal,
    tglEkonomi: legacyJurnal.tgl_transaksi,
    keterangan: keteranganFinal,
    adminId,
  });
}

/**
 * Geser tanggal ekonomi (tgl_transaksi) seluruh entri ORIGINAL & ADJUSTMENT
 * milik sebuah sumber ke tanggal baru — memperbaiki pelaporan periode TANPA
 * menyentuh saldo (jumlah kas tidak berubah, hanya periodenya).
 */
export async function updateSourceDate(t, { sourceTable, sourceId, tglBaru }) {
  await JurnalKas.update(
    { tgl_transaksi: tglBaru },
    {
      where: {
        source_table: sourceTable,
        source_id: sourceId,
        entry_type: { [Op.in]: [ENTRY_TYPES.ORIGINAL, ENTRY_TYPES.ADJUSTMENT] },
      },
      transaction: t,
    }
  );
}
