import jwt from 'jsonwebtoken';
import Admin from '@/lib/models/Admin';

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

function resolveJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 32) return secret;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET harus diatur di environment production (minimal 32 karakter)');
  }

  // Development only: remind developer to set JWT_SECRET
  if (!secret) {
    console.warn(
      '[auth] WARNING: JWT_SECRET tidak diset. ' +
      'Tambahkan JWT_SECRET ke .env.local (minimal 32 karakter). ' +
      'Server akan GAGAL di production tanpa variabel ini.',
    );
    // Generate a process-lifetime random secret so it is never a
    // guessable constant and is invalidated on every server restart.
    if (!globalThis.__DEV_JWT_SECRET__) {
      const { randomBytes } = require('crypto');
      globalThis.__DEV_JWT_SECRET__ = randomBytes(48).toString('hex');
    }
    return globalThis.__DEV_JWT_SECRET__;
  }

  // Secret exists but < 32 chars
  console.warn('[auth] WARNING: JWT_SECRET terlalu pendek (minimal 32 karakter).');
  return secret;
}

export function generateToken(payload, expiresIn = JWT_EXPIRES_IN) {
  return jwt.sign(payload, resolveJwtSecret(), { expiresIn });
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, resolveJwtSecret());
  } catch (error) {
    return null;
  }
}

export function getTokenFromRequest(request) {
  // Cek dari header Authorization
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  // Cek dari cookies (NextRequest)
  if (request.cookies?.get) {
    return request.cookies.get('auth_token')?.value || null;
  }

  // Fallback parser cookie mentah
  const cookieHeader = request.headers.get('cookie');
  if (cookieHeader) {
    const tokenPair = cookieHeader
      .split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('auth_token='));

    if (tokenPair) {
      return decodeURIComponent(tokenPair.substring('auth_token='.length));
    }
  }

  return null;
}

// Parse nilai akses (string JSON dari DB) menjadi object — null bila kosong/rusak
function parseAkses(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function verifyAuth(request) {
  const token = getTokenFromRequest(request);
  if (!token) {
    return { success: false, error: 'Token tidak ditemukan' };
  }

  const decoded = verifyToken(token);
  if (!decoded) {
    return { success: false, error: 'Token tidak valid atau kadaluarsa' };
  }

  // Hanya token sesi (typ: 'auth') yang boleh dipakai — menutup celah
  // pemakaian token jenis lain (mis. token captcha) sebagai token sesi
  if (decoded.typ !== 'auth') {
    return { success: false, error: 'Sesi tidak valid' };
  }

  // Re-fetch Admin dari DB agar jabatan/akses/is_active selalu terkini.
  // Ini menutup masalah token basi (jabatan/akses diubah) dan
  // admin yang sudah dinonaktifkan tetap bisa masuk.
  try {
    const admin = await Admin.findByPk(decoded.id);
    if (!admin || !admin.is_active) {
      return { success: false, error: 'Sesi tidak valid' };
    }

    return {
      success: true,
      user: {
        id: admin.id,
        username: admin.username,
        email: admin.email,
        nama_lengkap: admin.nama_lengkap,
        jabatan: admin.jabatan,
        akses: parseAkses(admin.akses),
        is_active: admin.is_active,
      },
    };
  } catch (error) {
    console.error('verifyAuth DB error:', error);
    // Fail-closed: bila gagal mengecek DB, sesi ditolak
    return { success: false, error: 'Sesi tidak valid' };
  }
}

export function createAuthResponse(user, tokenExpiresIn = JWT_EXPIRES_IN) {
  const token = generateToken({
    typ: 'auth', // penanda khusus token sesi (bukan token captcha, dsb.)
    id: user.id,
    username: user.username,
    email: user.email,
    nama_lengkap: user.nama_lengkap,
    jabatan: user.jabatan,
  }, tokenExpiresIn);

  return { token, user: {
    id: user.id,
    username: user.username,
    email: user.email,
    nama_lengkap: user.nama_lengkap,
    jabatan: user.jabatan,
    // akses (sudah diparse) untuk filtering menu di sisi client
    akses: parseAkses(user.akses),
    is_active: user.is_active === undefined ? undefined : Boolean(user.is_active),
  }};
}
