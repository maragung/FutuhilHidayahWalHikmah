/** @type {import('next').NextConfig} */

// Daftar origin yang diizinkan CORS — dipisah koma via env ALLOWED_ORIGINS.
// Contoh: https://tpq.example.com,https://admin.tpq.example.com
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Escape karakter spesial regex agar origin dicocokkan secara EKSAK
// (titik pada domain tidak boleh bertindak sebagai wildcard regex).
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Header keamanan untuk SEMUA route (tetap dipertahankan dari versi sebelumnya)
// + Content-Security-Policy baru.
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  // Content-Security-Policy untuk semua route.
  // 'unsafe-eval' pada script-src masih diperlukan untuk mode development
  // (React/Next dev tools); tetap dipertahankan sesuai kebutuhan saat ini.
  {
    key: 'Content-Security-Policy',
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
      "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
      "font-src 'self' data:; connect-src 'self'; object-src 'none'; " +
      "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  },
];

// Header CORS umum untuk /api (Access-Control-Allow-Origin di-set terpisah
// per-origin terdaftar lewat aturan `has` di bawah).
const corsHeaders = [
  { key: 'Access-Control-Allow-Methods', value: 'GET,POST,PUT,DELETE,OPTIONS' },
  {
    key: 'Access-Control-Allow-Headers',
    value: 'Content-Type, Authorization, x-idempotency-key, x-client-timezone, x-cron-secret',
  },
  { key: 'Access-Control-Max-Age', value: '86400' },
];

const nextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['sequelize', 'mysql2', 'pg-hstore'],
  async headers() {
    // Catatan: headers() Next.js bersifat statis (dievaluasi saat build/start),
    // tidak bisa membaca isi request secara langsung. Maka "set ACAO sesuai
    // Origin request bila terdaftar" diimplementasikan lewat pencocokan header
    // (`has`): satu aturan per origin terdaftar — hanya request dengan Origin
    // yang terdaftar yang mendapat Access-Control-Allow-Origin bernilai origin
    // tersebut. Origin tidak terdaftar → tidak ada ACAO (browser memblokir).
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
      // Aturan dinamis per-origin terdaftar (mencocokkan header Origin request)
      ...allowedOrigins.map((origin) => ({
        source: '/api/:path*',
        has: [{ type: 'header', key: 'origin', value: `^${escapeRegExp(origin)}$` }],
        headers: [
          { key: 'Access-Control-Allow-Origin', value: origin },
          { key: 'Vary', value: 'Origin' },
          ...corsHeaders,
        ],
      })),
      // Aturan dasar /api: header CORS umum + Vary: Origin selalu hadir.
      {
        source: '/api/:path*',
        headers: [{ key: 'Vary', value: 'Origin' }, ...corsHeaders],
      },
    ];
  },
};

module.exports = nextConfig;
