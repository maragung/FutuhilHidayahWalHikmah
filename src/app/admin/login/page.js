'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [captchaValue, setCaptchaValue] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaImage, setCaptchaImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Hanya untuk tampilan: tampilkan atau sembunyikan kata sandi
  const [showPassword, setShowPassword] = useState(false);

  const loadCaptcha = async () => {
    try {
      const res = await fetch('/api/captcha', { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        setCaptchaToken(data.data.token);
        setCaptchaImage(data.data.image);
      }
    } catch {
      setError('Gagal memuat captcha');
    }
  };

  useEffect(() => {
    loadCaptcha();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, captcha_token: captchaToken, captcha_value: captchaValue }),
      });

      const data = await res.json();

      if (data.success) {
        // Simpan token di localStorage
        localStorage.setItem('auth_token', data.data.token);
        // Simpan data user (termasuk akses terbaru untuk filtering menu)
        localStorage.setItem('admin_data', JSON.stringify(data.data.user));
        // Hormati ?redirect=... dari middleware (hanya path admin internal)
        const params = new URLSearchParams(window.location.search);
        const redirect = params.get('redirect');
        if (redirect && redirect.startsWith('/admin')) {
          router.push(redirect);
        } else {
          router.push('/admin/dashboard');
        }
      } else {
        setError(data.pesan || 'Login gagal');
        setCaptchaValue('');
        loadCaptcha();
      }
    } catch (err) {
      setError('Terjadi kesalahan, silakan coba lagi');
      setCaptchaValue('');
      loadCaptcha();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-primary-600 via-teal-700 to-primary-900 flex items-center justify-center p-4">
      {/* Lingkaran dekoratif */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -right-20 w-96 h-96 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute top-1/4 right-1/3 w-64 h-64 rounded-full bg-primary-300/10 blur-3xl" />

      <div className="relative z-10 w-full max-w-md">
        {/* Logo di atas kartu */}
        <div className="relative z-10 flex justify-center -mb-7">
          <Link href="/" aria-label="Beranda TPQ Futuhil Hidayah Wal Hikmah" className="w-14 h-14 rounded-2xl bg-gradient-to-br from-primary-400 to-primary-700 shadow-lg shadow-primary-600/30 flex items-center justify-center ring-4 ring-white/20 transition-transform duration-300 hover:scale-105">
            <span className="text-white text-2xl font-bold">ف</span>
          </Link>
        </div>

        <div className="bg-white rounded-2xl shadow-2xl p-8 pt-12 animate-scale-in">
          <h1 className="text-xl font-bold text-slate-900 text-center">Login Admin</h1>
          <p className="text-sm text-slate-500 text-center mt-1 mb-6">TPQ Futuhil Hidayah Wal Hikmah</p>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-start gap-2">
              <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p>{error}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="username" className="input-label">Username</label>
              <input
                type="text"
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input-field"
                placeholder="username"
                autoComplete="username"
                required
              />
            </div>

            <div>
              <label htmlFor="password" className="input-label">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-field pr-11"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 transition-colors"
                >
                  {showPassword ? (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="captcha" className="input-label">Captcha</label>
              <div className="flex items-center gap-2 mb-2">
                <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono tracking-widest">
                  {captchaImage ? (
                    <img src={captchaImage} alt="Captcha" className="h-12" />
                  ) : (
                    <div className="h-12 w-[180px] rounded bg-slate-100" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={loadCaptcha}
                  aria-label="Muat ulang captcha"
                  title="Muat ulang captcha"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 text-slate-500 hover:text-primary-600 hover:border-primary-300 hover:bg-primary-50 transition-colors"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </button>
              </div>
              <input
                type="text"
                id="captcha"
                value={captchaValue}
                onChange={(e) => setCaptchaValue(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                className="input-field tracking-widest uppercase"
                placeholder="Kode Captcha"
                required
                maxLength={6}
                aria-label="Kode captcha"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full py-2.5"
            >
              {loading ? (
                <>
                  <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <span>Masuk...</span>
                </>
              ) : (
                <span>Masuk</span>
              )}
            </button>
          </form>
        </div>

        <p className="text-center text-sm mt-6">
          <Link href="/" className="inline-flex items-center gap-1.5 text-primary-100 hover:text-white font-medium transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            Kembali ke Beranda
          </Link>
        </p>
        <p className="text-center text-primary-100/80 text-xs mt-3">Santri Qiroati</p>
      </div>
    </div>
  );
}
