'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createIdempotencyKey } from '@/lib/client-idempotency';

export default function KotakSaranPage() {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaImage, setCaptchaImage] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);
  
  const [formData, setFormData] = useState({
    nama_pengirim: '',
    email_pengirim: '',
    no_telp_pengirim: '',
    kategori: 'Saran',
    isi_saran: '',
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const loadCaptcha = async () => {
    setCaptchaLoading(true);
    try {
      const res = await fetch('/api/captcha', { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        setCaptchaToken(data.data.token);
        setCaptchaImage(data.data.image);
        setCaptchaAnswer('');
      } else {
        setError('Gagal memuat captcha');
      }
    } catch {
      setError('Gagal memuat captcha');
    } finally {
      setCaptchaLoading(false);
    }
  };

  useEffect(() => {
    loadCaptcha();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (formData.isi_saran.length < 10) {
      setError('Isi saran minimal 10 karakter');
      return;
    }

    if (!captchaToken || !captchaAnswer.trim()) {
      setError('Captcha wajib diisi');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess(false);

    try {
      const res = await fetch('/api/saran', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': createIdempotencyKey('saran')
        },
        body: JSON.stringify({
          ...formData,
          captcha_token: captchaToken,
          captcha_answer: captchaAnswer,
        }),
      });

      const data = await res.json();

      if (data.success) {
        setSuccess(true);
        setFormData({
          nama_pengirim: '',
          email_pengirim: '',
          no_telp_pengirim: '',
          kategori: 'Saran',
          isi_saran: '',
        });
        await loadCaptcha();
      } else {
        setError(data.pesan || 'Gagal mengirim saran');
        await loadCaptcha();
      }
    } catch (err) {
      setError('Gagal mengirim saran. Silakan coba lagi.');
      await loadCaptcha();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="animate-fade-in min-h-screen bg-gradient-to-br from-slate-50 to-primary-50">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-sm border-b border-slate-200/70">
        <div className="container mx-auto px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div>
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900">TPQ Futuhil Hidayah Wal Hikmah</h1>
              <p className="text-xs sm:text-sm text-slate-500">Santri Qiroati</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Link href="/" className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors">
                Beranda
              </Link>
              <Link href="/cek-pembayaran" className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors">
                Cek Pembayaran
              </Link>
              <Link href="/admin/login" className="px-3 py-1.5 rounded-lg text-sm font-medium text-primary-700 border border-primary-200 hover:border-primary-400 hover:bg-primary-50 transition-colors">
                Login Admin →
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto px-4 py-12">
        <div className="max-w-3xl mx-auto">
          {/* Kartu Form */}
          <div className="card p-6 sm:p-8 mb-8 shadow-lg">
            <div className="text-center mb-8">
              <div className="w-16 h-16 bg-gradient-to-br from-primary-500 to-primary-700 rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-lg shadow-primary-600/25">
                <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                </svg>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mb-3">Kotak Saran & Masukan</h2>
              <p className="text-slate-600 leading-relaxed">
                Sampaikan saran, kritik, atau pertanyaan Anda untuk membantu kami meningkatkan pelayanan TPQ.
                <br />
                Semua masukan akan diterima oleh pengurus dan ditindaklanjuti dengan baik.
              </p>
            </div>

            {/* Success Message */}
            {success && (
              <div className="mb-6 bg-primary-50 border border-primary-200 text-primary-700 rounded-xl p-4 flex items-start gap-3">
                <div className="bg-primary-100 rounded-lg p-2 flex-shrink-0">
                  <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div>
                  <p className="font-semibold text-primary-800">Terima kasih atas masukan Anda!</p>
                  <p className="text-primary-700 text-sm mt-1">
                    Saran Anda telah kami terima dan akan segera ditindaklanjuti oleh pengurus TPQ.
                  </p>
                </div>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="mb-6 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-4 flex items-start gap-2.5">
                <svg className="w-5 h-5 text-rose-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-sm font-medium">{error}</p>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label htmlFor="nama_pengirim" className="input-label">
                    Nama Lengkap <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    id="nama_pengirim"
                    name="nama_pengirim"
                    value={formData.nama_pengirim}
                    onChange={handleChange}
                    placeholder="Nama Anda"
                    className="input-field"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="email_pengirim" className="input-label">
                    Email (Opsional)
                  </label>
                  <input
                    type="email"
                    id="email_pengirim"
                    name="email_pengirim"
                    value={formData.email_pengirim}
                    onChange={handleChange}
                    placeholder="email@contoh.com"
                    className="input-field"
                  />
                </div>

                <div>
                  <label htmlFor="no_telp_pengirim" className="input-label">
                    No. Telepon (Opsional)
                  </label>
                  <input
                    type="tel"
                    id="no_telp_pengirim"
                    name="no_telp_pengirim"
                    value={formData.no_telp_pengirim}
                    onChange={handleChange}
                    placeholder="08xxxxxxxxxx"
                    className="input-field"
                  />
                </div>

                <div>
                  <label htmlFor="kategori" className="input-label">
                    Kategori <span className="text-rose-500">*</span>
                  </label>
                  <select
                    id="kategori"
                    name="kategori"
                    value={formData.kategori}
                    onChange={handleChange}
                    className="input-field"
                    required
                  >
                    <option value="Saran">Saran</option>
                    <option value="Kritik">Kritik</option>
                    <option value="Pertanyaan">Pertanyaan</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="isi_saran" className="input-label">
                  Isi Saran / Masukan <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="isi_saran"
                  name="isi_saran"
                  value={formData.isi_saran}
                  onChange={handleChange}
                  placeholder="Tuliskan saran, kritik, atau pertanyaan Anda di sini... (minimal 10 karakter)"
                  rows="6"
                  className="input-field resize-none"
                  required
                  minLength="10"
                ></textarea>
                <p className="help-text">
                  {formData.isi_saran.length} karakter
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50">
                <div className="flex items-center justify-between gap-4 mb-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-700">Verifikasi Captcha</p>
                    <p className="help-text">Masukkan 6 karakter pada gambar sebelum mengirim.</p>
                  </div>
                  <button
                    type="button"
                    onClick={loadCaptcha}
                    disabled={captchaLoading || loading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-primary-700 bg-primary-50 border border-primary-200 hover:bg-primary-100 hover:border-primary-300 rounded-lg disabled:opacity-50 transition-colors flex-shrink-0"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    {captchaLoading ? 'Memuat...' : 'Muat Ulang'}
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-4 items-center">
                  <div className="rounded-lg border border-slate-200 bg-white p-3 flex justify-center min-h-[90px]">
                    {captchaImage ? (
                      <img src={captchaImage} alt="Captcha" className="h-16 object-contain" />
                    ) : (
                      <span className="text-sm text-slate-400 self-center">Captcha belum tersedia</span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={captchaAnswer}
                    onChange={(e) => setCaptchaAnswer(e.target.value.toUpperCase())}
                    placeholder="Masukkan 6 karakter captcha"
                    className="input-field uppercase tracking-[0.3em]"
                    maxLength="6"
                    aria-label="Kode captcha"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || captchaLoading || !captchaToken}
                className="btn-primary w-full inline-flex items-center justify-center gap-2 py-3"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Mengirim...
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                    </svg>
                    Kirim Saran
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Info Card */}
          <div className="bg-sky-50 border border-sky-200 rounded-xl p-6">
            <div className="flex items-start">
              <svg className="w-6 h-6 text-sky-600 mr-3 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <p className="font-semibold text-sky-900 mb-2">Informasi Penting</p>
                <ul className="text-sky-800 text-sm space-y-2">
                  <li className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-sky-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Saran Anda akan dikirim langsung ke pengurus TPQ</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-sky-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Notifikasi email otomatis dikirim ke semua admin</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-sky-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Identitas Anda akan dijaga kerahasiaannya</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-sky-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Kami akan menindaklanjuti setiap masukan dengan serius</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200/70 mt-12">
        <div className="container mx-auto px-4 py-6 text-center text-slate-500 text-sm">
          <p>&copy; {new Date().getFullYear()} TPQ Futuhil Hidayah Wal Hikmah - Santri Qiroati</p>
        </div>
      </footer>
    </div>
  );
}
