import { NextResponse } from 'next/server';
import Admin from '@/lib/models/Admin';
import sequelize from '@/lib/db';
import { createAuthResponse } from '@/lib/auth';
import { verifyCaptchaPayload } from '@/lib/captcha';
import { checkRateLimit } from '@/lib/rate-limit';
// ── Lockout sederhana per-username (in-memory) ──────────────────────────────
// 5 kegagalan kredensial → username terkunci 15 menit.
const LOGIN_FAIL_MAX = 5;
const LOGIN_FAIL_LOCK_MS = 15 * 60 * 1000;

/** @type {Map<string, {count: number, lockedUntil: number, lastAt: number}>} */
const loginFailures = new Map();

function normalizeUsername(u) {
  return String(u || '').trim().toLowerCase();
}

function pruneLoginFailures() {
  const now = Date.now();
  for (const [key, entry] of loginFailures) {
    // Hapus entry yang sudah tidak relevan (lock habis atau tidak aktif > 15 menit)
    if ((entry.lockedUntil && entry.lockedUntil <= now) || now - entry.lastAt > LOGIN_FAIL_LOCK_MS) {
      loginFailures.delete(key);
    }
  }
}

function isLocked(usernameKey) {
  const entry = loginFailures.get(usernameKey);
  if (!entry || !entry.lockedUntil) return false;
  if (entry.lockedUntil > Date.now()) return true;
  loginFailures.delete(usernameKey);
  return false;
}

function recordFailedLogin(usernameKey) {
  if (loginFailures.size > 500) pruneLoginFailures();
  const entry = loginFailures.get(usernameKey) || { count: 0, lockedUntil: 0, lastAt: 0 };
  entry.count += 1;
  entry.lastAt = Date.now();
  if (entry.count >= LOGIN_FAIL_MAX) {
    entry.lockedUntil = Date.now() + LOGIN_FAIL_LOCK_MS;
    entry.count = 0; // reset hitungan setelah terkunci
  }
  loginFailures.set(usernameKey, entry);
}

function clearFailedLogin(usernameKey) {
  loginFailures.delete(usernameKey);
}

export async function POST(request) {
  try {

    // Rate limit per IP: maksimal 10 percobaan / 15 menit
    const rl = await checkRateLimit(request, { max: 10 });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, pesan: 'Terlalu banyak percobaan login. Coba lagi nanti.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec || 60) } }
      );
    }

    const { username, password, captcha_token, captcha_value } = await request.json();

    if (!username || !password) {
      return NextResponse.json(
        { success: false, pesan: 'Username dan password harus diisi' },
        { status: 400 }
      );
    }

    // Lockout per-username: 5 kegagalan → terkunci 15 menit
    const usernameKey = normalizeUsername(username);
    if (isLocked(usernameKey)) {
      return NextResponse.json(
        { success: false, pesan: 'Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam 15 menit.' },
        { status: 429 }
      );
    }

    const captchaCheck = verifyCaptchaPayload(captcha_token, captcha_value);
    if (!captchaCheck.valid) {
      return NextResponse.json(
        { success: false, pesan: captchaCheck.message },
        { status: 400 }
      );
    }

    const admin = await Admin.findOne({
      where: {
        is_active: true,
        username,
      },
    });

    if (!admin) {
      recordFailedLogin(usernameKey);
      return NextResponse.json(
        { success: false, pesan: 'Username atau password salah' },
        { status: 401 }
      );
    }

    const isValid = await admin.validPassword(password);

    if (!isValid) {
      recordFailedLogin(usernameKey);
      return NextResponse.json(
        { success: false, pesan: 'Username atau password salah' },
        { status: 401 }
      );
    }

    clearFailedLogin(usernameKey);
    const authData = createAuthResponse(admin);

    const response = NextResponse.json({
      success: true,
      pesan: 'Login berhasil',
      data: authData,
    });

    // Set cookie
    response.cookies.set('auth_token', authData.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60, // 7 hari
    });

    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
