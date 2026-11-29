const { Sequelize } = require('sequelize');
const mysql2 = require('mysql2');
const fs = require('fs');
const path = require('path');

// SSL diperlukan untuk cloud database seperti Aiven, PlanetScale, dll.
// Set DB_SSL=true di .env untuk mengaktifkan SSL
// Set DB_SSL_CA=ssl/ca.pem (path relatif dari root project) untuk verifikasi CA cert
const sslEnabled = process.env.DB_SSL === 'true';

let sslCa = null;
if (sslEnabled && process.env.DB_SSL_CA) {
  const caPath = path.resolve(process.cwd(), process.env.DB_SSL_CA);
  if (fs.existsSync(caPath)) {
    sslCa = fs.readFileSync(caPath);
  }
}

// Nama database — SATU sumber kebenaran untuk aplikasi maupun skrip CLI
// (backup.js, restore.js, migrasi). Default harus sama dengan README.md
// dan .env.example: 'tpq_futuhil_hidayah'.
const DB_NAME = process.env.DB_NAME || 'tpq_futuhil_hidayah';

const sequelize = new Sequelize(
  DB_NAME,
  process.env.DB_USER || 'root',
  process.env.DB_PASSWORD || '',
  {
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    dialect: 'mysql',
    dialectModule: mysql2,
    logging: process.env.NODE_ENV === 'development' ? console.log : false,
    timezone: '+07:00',
    define: {
      timestamps: true,
      underscored: true,
    },
    pool: {
      // CATATAN SERVERLESS: di Vercel setiap lambda/serverless function punya
      // pool-nya sendiri-sendiri, jadi pool.max harus kecil agar koneksi MySQL
      // (yang punya batas max_connections) tidak cepat habis bila banyak
      // instance function berjalan bersamaan. Default 5, atur via DB_POOL_MAX.
      max: Number(process.env.DB_POOL_MAX || 5),
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
    ...(sslEnabled && {
      dialectOptions: {
        ssl: {
          require: true,
          rejectUnauthorized: sslCa ? true : false, // verifikasi CA jika cert tersedia
          ...(sslCa && { ca: sslCa }),
        },
      },
    }),
  }
);

module.exports = sequelize;
// Ekspor tambahan konstanta nama DB agar skrip CLI CommonJS tinggal:
//   const sequelize = require('./db');
//   const { DB_NAME } = require('./db');
module.exports.DB_NAME = DB_NAME;
