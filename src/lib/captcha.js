import jwt from 'jsonwebtoken';
import crypto from 'crypto';

const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CAPTCHA_EXPIRES_IN = '5m'; // kedaluwarsa token captcha

// Secret captcha DIPISAH dari secret auth (JWT_SECRET) agar token captcha
// tidak bisa dipakai sebagai token sesi dan sebaliknya. Lapis kedua:
// verifyAuth juga menolak token tanpa typ 'auth'.
function getCaptchaSecret() {
  // Prioritas: CAPTCHA_SECRET eksplisit
  if (process.env.CAPTCHA_SECRET) return process.env.CAPTCHA_SECRET;

  // Turunkan secret khusus captcha dari JWT_SECRET (hash :captcha)
  const jwtSecret = process.env.JWT_SECRET;
  if (jwtSecret) {
    return crypto.createHash('sha256').update(jwtSecret + ':captcha').digest('hex');
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('CAPTCHA_SECRET (atau JWT_SECRET) harus diatur pada environment production');
  }

  // Development only: secret acak per-proses, bukan konstanta tetap
  console.warn(
    '[captcha] WARNING: CAPTCHA_SECRET/JWT_SECRET tidak diset — ' +
    'memakai secret acak sementara (khusus development). Production akan GAGAL ' +
    'tanpa variabel ini.'
  );
  if (!globalThis.__DEV_CAPTCHA_SECRET__) {
    globalThis.__DEV_CAPTCHA_SECRET__ = crypto.randomBytes(48).toString('hex');
  }
  return globalThis.__DEV_CAPTCHA_SECRET__;
}

export function generateCaptchaCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i++) {
    // crypto.randomInt — tidak bisa diprediksi seperti Math.random
    code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
  }
  return code;
}

// Hash HMAC-SHA256 dari kode — kode captcha TIDAK PERNAH dimasukkan ke
// payload token sebagai plaintext (skema stateless-HMAC)
function hmacCode(code) {
  return crypto
    .createHmac('sha256', getCaptchaSecret())
    .update(String(code || '').toUpperCase())
    .digest('hex');
}

// Perbandingan hash secara timing-safe
function safeEqualHex(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createCaptchaToken(code) {
  const codeHash = hmacCode(code);
  return jwt.sign(
    { typ: 'captcha', codeHash, jti: crypto.randomUUID() },
    getCaptchaSecret(),
    { expiresIn: CAPTCHA_EXPIRES_IN }
  );
}

export function verifyCaptchaPayload(token, answer) {
  if (!token || !answer) {
    return { valid: false, message: 'Captcha wajib diisi' };
  }

  try {
    const decoded = jwt.verify(token, getCaptchaSecret());
    if (decoded?.typ !== 'captcha' || !decoded.codeHash) {
      return { valid: false, message: 'Captcha tidak valid' };
    }

    // Cek kedaluwarsa eksplisit (jwt.verify sebenarnya sudah memeriksa exp)
    if (typeof decoded.exp !== 'number' || decoded.exp * 1000 < Date.now()) {
      return { valid: false, message: 'Captcha kadaluarsa atau tidak valid' };
    }

    // Bandingkan hash jawaban dengan hash kode secara timing-safe.
    // Catatan: stateless murni tidak bisa single-use — kompensasi via
    // kode 6 karakter, kedaluwarsa 5 menit, dan rate limit endpoint.
    if (!safeEqualHex(hmacCode(answer), decoded.codeHash)) {
      return { valid: false, message: 'Captcha salah' };
    }

    return { valid: true };
  } catch {
    return { valid: false, message: 'Captcha kadaluarsa atau tidak valid' };
  }
}

export function buildCaptchaSvg(code) {
  const chars = String(code || '').split('');
  const len = Math.max(chars.length, 1);

  // Dimensi menyesuaikan panjang kode agar 6 karakter tetap terbaca
  const w = 70 + len * 30;
  const h = 70;
  const fontSize = len >= 5 ? 28 : 34;
  const startX = 18;
  const step = (w - 36) / len;

  const noiseLines = Array.from({ length: 8 }).map((_, i) => {
    const x1 = (i * 31) % w;
    const y1 = (i * 17) % h;
    const x2 = (x1 + 90 + (i * 11)) % w;
    const y2 = (y1 + 30 + (i * 7)) % h;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(60,60,60,0.25)" stroke-width="1.2" />`;
  }).join('');

  const noiseDots = Array.from({ length: 30 }).map((_, i) => {
    const cx = (i * 19 + 13) % w;
    const cy = (i * 23 + 9) % h;
    return `<circle cx="${cx}" cy="${cy}" r="1.3" fill="rgba(30,30,30,0.2)" />`;
  }).join('');

  const text = chars.map((ch, i) => {
    const x = Math.round(startX + i * step + 8);
    const y = 46 + ((i % 2) * 4 - 2);
    const rot = (i % 2 === 0 ? -10 : 11);
    return `<text x="${x}" y="${y}" font-size="${fontSize}" font-family="monospace" font-weight="700" fill="#0f172a" transform="rotate(${rot} ${x} ${y})">${ch}</text>`;
  }).join('');

  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="100%" height="100%" rx="10" fill="#f8fafc"/>
    ${noiseLines}
    ${noiseDots}
    ${text}
  </svg>
  `;
}
