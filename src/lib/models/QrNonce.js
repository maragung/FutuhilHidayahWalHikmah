const { DataTypes } = require('sequelize');
const sequelize = require('../db');

// One-time QR nonce — tabel pendukung src/lib/qr-nonce.js.
// Yang disimpan adalah HASH SHA-256 dari nonce (CHAR(64) hex), bukan nonce
// mentahnya, sehingga bocornya tabel ini tidak bisa dipakai menukar token.
// Konsumsi satu-kali dijamin lewat UPDATE atomik:
//   UPDATE qr_nonces SET used_at = ? WHERE nonce_hash = SHA2(?, 256)
//     AND used_at IS NULL AND expires_at > ?
//
// Semua waktu (created_at / expires_at / used_at) epoch ms (BIGINT) agar
// perbandingan atomik tidak tergantung timezone koneksi MySQL.
const QrNonce = sequelize.define('QrNonce', {
  nonce_hash: {
    type: DataTypes.CHAR(64),
    primaryKey: true,
  },
  admin_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  server_url: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  created_at: {
    type: DataTypes.BIGINT,
    allowNull: false,
  },
  expires_at: {
    type: DataTypes.BIGINT,
    allowNull: false,
  },
  used_at: {
    type: DataTypes.BIGINT,
    allowNull: true,
  },
}, {
  tableName: 'qr_nonces',
  // Kolom created_at di atas adalah epoch ms milik kita sendiri — matikan
  // timestamp DATETIME bawaan Sequelize agar tidak bentrok nama kolom.
  timestamps: false,
  paranoid: false,
  indexes: [
    {
      name: 'idx_qr_nonces_expires_at',
      fields: ['expires_at'],
    },
  ],
});

module.exports = QrNonce;
