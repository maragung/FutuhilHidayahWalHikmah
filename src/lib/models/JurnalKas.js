const { DataTypes } = require('sequelize');
const sequelize = require('../db');

const JurnalKas = sequelize.define('JurnalKas', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  tgl_transaksi: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  tanggal_aksi: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  jenis: {
    type: DataTypes.ENUM('Masuk', 'Keluar'),
    allowNull: false,
  },
  nominal: {
    type: DataTypes.DECIMAL(15, 2),
    allowNull: false,
  },
  referensi_kode: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  keterangan: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  saldo_berjalan: {
    type: DataTypes.DECIMAL(15, 2),
    allowNull: false,
  },
  admin_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'admins',
      key: 'id',
    },
  },
  // ── Tautan sumber ledger (baru) ─────────────────────────────
  // source_table + source_id → baris transaksi asal (pengeluaran,
  // pembayaran_spp, infak_sedekah, pembayaran_lain).
  // entry_type → ORIGINAL | ADJUSTMENT | REVERSAL.
  source_table: {
    type: DataTypes.STRING(30),
    allowNull: true,
    comment: 'Nama tabel sumber transaksi (pengeluaran/pembayaran_spp/infak_sedekah/pembayaran_lain)',
  },
  source_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    comment: 'Id baris pada tabel sumber',
  },
  entry_type: {
    type: DataTypes.STRING(12),
    allowNull: true,
    defaultValue: 'ORIGINAL',
    comment: 'ORIGINAL | ADJUSTMENT | REVERSAL',
  },
}, {
  tableName: 'jurnal_kas',
  timestamps: true,
  paranoid: false,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  deletedAt: 'deleted_at',
  indexes: [
    // Pencarian entri berdasarkan referensi (backfill & audit)
    { name: 'idx_jurnal_referensi_kode', fields: ['referensi_kode'] },
    // Pencarian seluruh entri milik sebuah sumber + jenis entri
    { name: 'idx_jurnal_source', fields: ['source_table', 'source_id', 'entry_type'] },
    // Pelaporan periode (laporan kas per tanggal + jenis)
    { name: 'idx_jurnal_tgl_jenis', fields: ['tgl_transaksi', 'jenis'] },
  ],
});

module.exports = JurnalKas;
