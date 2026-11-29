const { DataTypes } = require('sequelize');
const sequelize = require('../db');

// Catatan hit rate-limit — SATU BARIS PER HIT (bukan agregat per window).
// Penyimpanan berbasis DB, bukan Map in-memory, agar limit tetap berlaku
// lintas instance serverless (setiap lambda Vercel punya memori sendiri,
// jadi Map lama tidak pernah berbagi hitungan).
//
// Cara pakai (lihat src/lib/rate-limit.js):
//   1. INSERT satu baris (k, window_start = sekarang, hits = 1) — selalu dicatat.
//   2. COUNT(*) WHERE k = ? AND window_start > (sekarang - windowMs).
//   3. allowed = jumlah <= max.
//
// Kolom `k` sengaja ringkas & terindeks bersama `window_start` agar query
// hitungan cepat. Kolom `hits` selalu bernilai 1 pada strategi satu-baris-per-hit;
// disediakan untuk kompatibilitas skema bila kelak dipakai agregasi.
const RateLimitHit = sequelize.define('RateLimitHit', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  k: {
    type: DataTypes.STRING(191),
    allowNull: false,
  },
  window_start: {
    type: DataTypes.BIGINT,
    allowNull: false,
  },
  hits: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1,
  },
}, {
  tableName: 'rate_limit_hits',
  // Waktu kejadian direpresentasikan window_start (epoch ms BIGINT),
  // bukan kolom timestamp bawaan Sequelize.
  timestamps: false,
  paranoid: false,
  indexes: [
    {
      name: 'idx_rate_limit_hits_k_window',
      fields: ['k', 'window_start'],
    },
  ],
});

module.exports = RateLimitHit;
