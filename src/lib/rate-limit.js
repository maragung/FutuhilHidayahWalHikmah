/**
 * In-memory IP rate limiter.
 *
 * Suitable for single-process (Node.js / Next.js dev & single-instance VPS).
 * For multi-instance or serverless deployments replace the store with Redis
 * (e.g. @upstash/ratelimit).
 */

const WINDOW_MS    = 15 * 60 * 1000; // 15-minute sliding window (default lama)
const MAX_ATTEMPTS = 5;               // max allowed per window (default lama)

/** @type {Map<string, {count: number, resetAt: number}>} */
const store = new Map();

/** Remove expired entries to prevent unbounded memory growth. */
function cleanup() {
  const now = Date.now();
  for (const [key, entry] of store) {
    if (entry.resetAt < now) store.delete(key);
  }
}

/**
 * Extract the real client IP from common proxy headers.
 * @param {import('next/server').NextRequest} request
 * @returns {string}
 */
function getClientIp(request) {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    request.headers.get('x-real-ip') ||
    request.headers.get('cf-connecting-ip') || // Cloudflare
    'unknown'
  );
}

/**
 * Kunci endpoint dari URL request — dipakai agar counter antar endpoint
 * tidak saling berbagi/berbenturan.
 * @param {import('next/server').NextRequest} request
 * @returns {string}
 */
function getRouteKey(request) {
  try {
    return new URL(request.url).pathname || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Cek hitungan di store untuk sebuah key (dipakai internal).
 */
function checkByKey(key, max, windowMs) {
  const now = Date.now();
  const entry = store.get(key);

  if (!entry || entry.resetAt < now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: max - 1 };
  }

  entry.count += 1;

  if (entry.count > max) {
    const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
    return { allowed: false, retryAfterSec };
  }

  return { allowed: true, remaining: max - entry.count };
}

/**
 * Check whether the caller is within rate-limit quota.
 *
 * Bentuk lama (dipertahankan agar pemanggil lama — qr-exchange & app-login —
 * tidak rusak):
 *   checkRateLimit(request)                      → key = IP,     max 5 / 15 menit
 *   checkRateLimit(request, 'prefix:key-lain')    → key custom,   max 5 / 15 menit
 *
 * Bentuk baru (opsional):
 *   checkRateLimit(request, { max, windowMs, key })
 *   - max       : batas hitungan (default 5)
 *   - windowMs  : durasi window dalam ms (default 15 menit)
 *   - key       : kunci eksplisit (default: "<path-endpoint>:<IP>" sehingga
 *                 limit tiap endpoint tidak saling berbagi counter)
 *
 * @param {import('next/server').NextRequest} request
 * @param {string|null|{max?: number, windowMs?: number, key?: string}} [opts]
 * @returns {{ allowed: boolean, remaining?: number, retryAfterSec?: number }}
 */
export function checkRateLimit(request, opts = null) {
  cleanup();

  let max = MAX_ATTEMPTS;
  let windowMs = WINDOW_MS;
  let key;

  if (typeof opts === 'string') {
    // Kompatibilitas pemanggil lama (keyOverride string)
    key = opts;
  } else if (opts && typeof opts === 'object') {
    max = opts.max ?? MAX_ATTEMPTS;
    windowMs = opts.windowMs ?? WINDOW_MS;
    key = opts.key ?? `${getRouteKey(request)}:${getClientIp(request)}`;
  } else {
    // Perilaku default lama: key = IP murni (kompatibel dengan resetLimit(ip))
    key = getClientIp(request);
  }

  return checkByKey(key, max, windowMs);
}

/**
 * Helper rate-limit berdasarkan key bebas (mis. per-username, per-NIK).
 * @param {string} key
 * @param {number} [max]
 * @param {number} [windowMs]
 * @returns {{ allowed: boolean, remaining?: number, retryAfterSec?: number }}
 */
export function rateLimitByKey(key, max = MAX_ATTEMPTS, windowMs = WINDOW_MS) {
  cleanup();
  return checkByKey(String(key), max, windowMs);
}

/**
 * Reset the counter for a key (call after successful login to clear penalty).
 * @param {string} key
 */
export function resetLimit(key) {
  store.delete(key);
}
