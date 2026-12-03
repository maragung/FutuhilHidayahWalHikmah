'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { safeHexColor } from '@/lib/color';

export default function CekPembayaranPage() {
  const [nik, setNik] = useState('');
  const [loading, setLoading] = useState(false);
  const [santri, setSantri] = useState(null);
  const [pembayaran, setPembayaran] = useState([]);
  const [error, setError] = useState('');
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [captchaValue, setCaptchaValue] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaImage, setCaptchaImage] = useState('');
  // Toggle tampilan NIK penuh pada hasil pencarian (default: disamarkan)
  const [showFullNik, setShowFullNik] = useState(false);
  const [settings, setSettings] = useState({
    nama_tpq: 'TPQ Futuhil Hidayah Wal Hikmah',
    warna_non_subsidi: '#04B816',
    warna_subsidi: '#045EB8',
    tahun_mulai_pembukuan: String(new Date().getFullYear()),
  });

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
    const loadSettings = async () => {
      try {
        const res = await fetch('/api/publik/pengaturan', { cache: 'no-store' });
        const data = await res.json();
        if (data.success) {
          setSettings((prev) => ({ ...prev, ...data.data }));
          const startYear = parseInt(data.data.tahun_mulai_pembukuan || new Date().getFullYear());
          if (tahun < startYear) setTahun(startYear);
        }
      } catch {}
    };
    loadSettings();
  }, []);

  const getYearOptions = () => {
    const currentYear = new Date().getFullYear();
    const startYear = parseInt(settings.tahun_mulai_pembukuan || currentYear);
    const years = [];
    for (let year = currentYear; year >= startYear; year--) years.push(year);
    return years;
  };

  const namaBulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 
                    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const warnaNonSubsidi = safeHexColor(settings.warna_non_subsidi, '#04B816');
  const warnaSubsidi = safeHexColor(settings.warna_subsidi, '#045EB8');

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0
    }).format(amount || 0);
  };

  // Samarkan NIK: hanya tampilkan 4 digit awal + 4 digit akhir
  const maskNik = (value) => {
    const s = String(value || '');
    if (s.length <= 8) return s;
    return `${s.slice(0, 4)}${'\u2022'.repeat(s.length - 8)}${s.slice(-4)}`;
  };

  const handleCari = async (e) => {
    e.preventDefault();
    
    if (nik.length < 10) {
      setError('NIK harus minimal 10 digit');
      return;
    }

    // Normalisasi captcha (trim + huruf besar) sebelum dikirim
    const captchaAnswer = captchaValue.trim().toUpperCase();
    if (captchaAnswer.length !== 6) {
      setError('Captcha wajib diisi 6 karakter');
      return;
    }

    setLoading(true);
    setError('');
    setSantri(null);
    setPembayaran([]);
    setShowFullNik(false);

    try {
      const res = await fetch(`/api/publik/santri/${nik}?tahun=${tahun}&captcha_token=${encodeURIComponent(captchaToken)}&captcha_value=${encodeURIComponent(captchaAnswer)}`);
      const data = await res.json();

      if (data.success) {
        const santriData = data.data;
        setSantri(santriData);
        setPembayaran(santriData?.pembayaran || []);
        
        if (!santriData) {
          setError('Data santri dengan NIK tersebut tidak ditemukan');
        }
      } else {
        setError(data.pesan || 'Data tidak ditemukan');
        setCaptchaValue('');
        loadCaptcha();
      }
    } catch (err) {
      setError('Gagal mengambil data. Silakan coba lagi.');
      setCaptchaValue('');
      loadCaptcha();
    } finally {
      setLoading(false);
    }
  };

  const isPaid = (bulan) => {
    return pembayaran.some(p => p.bulan_spp === bulan && p.tahun_spp === tahun);
  };

  return (
    <div className="animate-fade-in min-h-screen bg-gradient-to-br from-slate-50 to-primary-50">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-sm border-b border-slate-200/70">
        <div className="container mx-auto px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div>
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900">{settings.nama_tpq}</h1>
              <p className="text-xs sm:text-sm text-slate-500">Santri Qiroati</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Link href="/" className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors">
                Beranda
              </Link>
              <Link href="/kotak-saran" className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors">
                Kotak Saran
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
        <div className="max-w-4xl mx-auto">
          {/* Kartu Pencarian */}
          <div className="card p-6 sm:p-8 mb-8 shadow-lg">
            <div className="text-center mb-8">
              <div className="w-16 h-16 bg-gradient-to-br from-primary-500 to-primary-700 rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-lg shadow-primary-600/25">
                <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mb-2">Cek Status Pembayaran SPP</h2>
              <p className="text-slate-600">Masukkan NIK untuk melihat riwayat pembayaran santri</p>
            </div>

            {/* Form Pencarian */}
            <form onSubmit={handleCari} className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="flex-1">
                  <label htmlFor="nik" className="input-label">
                    Nomor Induk Kependudukan (NIK)
                  </label>
                  <input
                    type="text"
                    id="nik"
                    value={nik}
                    onChange={(e) => setNik(e.target.value.replace(/\D/g, ''))}
                    placeholder="Masukkan NIK santri"
                    maxLength="16"
                    className="input-field"
                    required
                  />
                  <p className="help-text">NIK sesuai dokumen santri (sesuai kartu keluarga/akta)</p>
                </div>
                <div className="w-full sm:w-32">
                  <label htmlFor="tahun" className="input-label">Tahun</label>
                  <select
                    id="tahun"
                    value={tahun}
                    onChange={(e) => setTahun(parseInt(e.target.value))}
                    className="input-field"
                  >
                    {getYearOptions().map(y => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="captcha" className="input-label">Captcha</label>
                <div className="flex items-center gap-2 mb-2">
                  {captchaImage ? (
                    <img src={captchaImage} alt="Captcha" className="h-12 rounded-lg border border-slate-200" />
                  ) : (
                    <div className="h-12 w-[200px] rounded-lg border border-slate-200 bg-slate-50" />
                  )}
                  <button
                    type="button"
                    onClick={loadCaptcha}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-600 hover:text-primary-700 hover:border-primary-300 hover:bg-primary-50 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    Muat Ulang
                  </button>
                </div>
                <input
                  type="text"
                  id="captcha"
                  value={captchaValue}
                  onChange={(e) => setCaptchaValue(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                  placeholder="Masukkan 6 karakter captcha"
                  maxLength={6}
                  className="input-field tracking-wide uppercase"
                  aria-label="Kode captcha"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full inline-flex items-center justify-center gap-2 py-3"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Mencari...
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                    Cek Pembayaran
                  </>
                )}
              </button>
            </form>

            {error && (
              <div className="mt-4 p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-sm flex items-start gap-2.5">
                <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p>{error}</p>
              </div>
            )}
          </div>

          {/* Keadaan Awal */}
          {!santri && !loading && !error && (
            <div className="empty-state">
              <svg className="w-14 h-14 mx-auto mb-3 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p className="font-medium text-slate-700">Belum ada data yang ditampilkan</p>
              <p className="text-sm text-slate-500 mt-1">
                Masukkan NIK santri, pilih tahun, lalu isi kode captcha di atas untuk melihat status pembayaran SPP.
              </p>
            </div>
          )}

          {/* Hasil Pencarian */}
          {santri && (
            <div className="space-y-6 animate-fade-in">
              {/* Pengaman: bila suatu saat data santri nonaktif ikut tampil, beri pesan status jelas */}
              {santri.status_aktif === false && (
                <div className="p-4 bg-amber-50 border-l-4 border-amber-500 rounded-lg flex items-start gap-2.5">
                  <svg className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M5.07 19H19a2 2 0 001.74-3L13.74 4a2 2 0 00-3.48 0l-7 12A2 2 0 005.07 19z" />
                  </svg>
                  <p className="text-sm text-amber-800">
                    Santri ini berstatus tidak aktif. Data hanya ditampilkan sebagai arsip.
                  </p>
                </div>
              )}

              {/* Info Santri */}
              <div className="card">
                <div className="flex items-center gap-3 mb-4">
                  <div className="bg-primary-100 rounded-lg p-2.5">
                    <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900">Informasi Santri</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-slate-500">NIK</p>
                    <p className="font-semibold text-slate-900">
                      {showFullNik ? santri.nik : maskNik(santri.nik)}
                      <button
                        type="button"
                        onClick={() => setShowFullNik((prev) => !prev)}
                        className="ml-2 text-xs font-medium text-primary-600 hover:text-primary-700 underline"
                      >
                        {showFullNik ? 'Sembunyikan' : 'Lihat penuh'}
                      </button>
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-500">Nama Lengkap</p>
                    <p className="font-semibold" style={{ color: santri.is_subsidi ? warnaSubsidi : warnaNonSubsidi }}>{santri.nama_lengkap}</p>
                    <p className="text-xs mt-1" style={{ color: santri.is_subsidi ? warnaSubsidi : warnaNonSubsidi }}>
                      {santri.is_subsidi ? 'Subsidi' : 'Non Subsidi'}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-500">Jilid</p>
                    <p className="font-semibold text-slate-900">{santri.jilid}</p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-500">Tanggal Mendaftar</p>
                    <p className="font-semibold text-slate-900">
                      {santri.tgl_mendaftar
                        ? new Date(santri.tgl_mendaftar).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
                        : '-'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Status Pembayaran */}
              <div className="card">
                <div className="flex items-center gap-3 mb-4">
                  <div className="bg-primary-100 rounded-lg p-2.5">
                    <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900">
                    Status Pembayaran SPP Tahun {tahun}
                  </h3>
                </div>

                <div className="mb-4 p-3 bg-sky-50 border-l-4 border-sky-500 rounded-lg flex items-start gap-2.5">
                  <svg className="w-5 h-5 text-sky-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <p className="text-sm text-sky-800">
                    Kewajiban pembayaran dimulai dari bulan pendaftaran:
                    <span className="font-semibold"> {new Date(santri.tgl_mendaftar).toLocaleDateString('id-ID', { year: 'numeric', month: 'long' })}</span>
                  </p>
                </div>

                <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 mb-6">
                  {[...Array(12)].map((_, idx) => {
                    const bulan = idx + 1;
                    const paid = isPaid(bulan);
                    
                    // Cek apakah bulan sebelum bulan pendaftaran
                    const tglMendaftar = new Date(santri.tgl_mendaftar);
                    const bulanDaftar = tglMendaftar.getMonth() + 1;
                    const tahunDaftar = tglMendaftar.getFullYear();
                    
                    let isBeforeRegistration = false;
                    if (tahun === tahunDaftar && bulan < bulanDaftar) {
                      isBeforeRegistration = true;
                    } else if (tahun < tahunDaftar) {
                      isBeforeRegistration = true;
                    }
                    
                    // Bulan sebelum pendaftaran - tidak ditampilkan sebagai kewajiban
                    if (isBeforeRegistration) {
                      return (
                        <div
                          key={bulan}
                          className="p-4 rounded-lg text-center bg-amber-50 border-2 border-amber-200"
                        >
                          <p className="text-xs text-amber-700 mb-1">{namaBulan[idx]}</p>
                          <svg className="w-6 h-6 mx-auto text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          <p className="text-xs text-amber-700 mt-1">Belum Terdaftar</p>
                        </div>
                      );
                    }
                    
                    return (
                      <div
                        key={bulan}
                        className={`p-4 rounded-lg text-center transition-all ${
                          paid
                            ? 'bg-primary-100 border-2 border-primary-500'
                            : 'bg-rose-50 border-2 border-rose-300'
                        }`}
                      >
                        <p className="text-xs text-slate-600 mb-1">{namaBulan[idx]}</p>
                        {paid ? (
                          <svg className="w-6 h-6 mx-auto text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        ) : (
                          <svg className="w-6 h-6 mx-auto text-rose-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        )}
                        <p className={`text-xs mt-1 font-medium ${paid ? 'text-primary-700' : 'text-rose-600'}`}>
                          {paid ? 'Lunas' : 'Belum'}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Ringkasan */}
                <div className="border-t border-slate-200/70 pt-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {(() => {
                      // Hitung bulan yang wajib dibayar (dari bulan pendaftaran)
                      const tglMendaftar = new Date(santri.tgl_mendaftar);
                      const bulanDaftar = tglMendaftar.getMonth() + 1;
                      const tahunDaftar = tglMendaftar.getFullYear();
                      
                      let totalWajib = 0;
                      if (tahun > tahunDaftar) {
                        totalWajib = 12;
                      } else if (tahun === tahunDaftar) {
                        totalWajib = 12 - bulanDaftar + 1;
                      }
                      
                      const sudahBayar = pembayaran.length;
                      const belumBayar = Math.max(0, totalWajib - sudahBayar);
                      
                      return (
                        <>
                          <div className="text-center p-3 bg-primary-50 rounded-xl">
                            <p className="stat-label">Sudah Bayar</p>
                            <p className="stat-value text-primary-600">{sudahBayar} Bulan</p>
                          </div>
                          <div className="text-center p-3 bg-rose-50 rounded-xl">
                            <p className="stat-label">Belum Bayar</p>
                            <p className="stat-value text-rose-600">{belumBayar} Bulan</p>
                          </div>
                          <div className="text-center p-3 bg-sky-50 rounded-xl">
                            <p className="stat-label">Total Dibayar</p>
                            <p className="stat-value text-sky-600">
                              {formatCurrency(pembayaran.reduce((sum, p) => sum + parseFloat(p.nominal), 0))}
                            </p>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Riwayat Pembayaran */}
              {pembayaran.length > 0 && (
                <div className="card">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="bg-primary-100 rounded-lg p-2.5">
                      <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900">Riwayat Pembayaran Detail</h3>
                  </div>
                  <div className="table-container">
                    <table className="w-full">
                      <thead>
                        <tr className="table-header">
                          <th className="px-4 py-3 text-left">Tanggal</th>
                          <th className="px-4 py-3 text-left">Bulan</th>
                          <th className="px-4 py-3 text-right">Nominal</th>
                          <th className="px-4 py-3 text-center">Metode</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pembayaran.map((p, idx) => (
                          <tr key={idx} className="table-row">
                            <td className="table-cell">
                              {new Date(p.tgl_bayar).toLocaleDateString('id-ID')}
                            </td>
                            <td className="table-cell">
                              {namaBulan[p.bulan_spp - 1]} {p.tahun_spp}
                            </td>
                            <td className="table-cell text-right font-semibold text-primary-600">
                              {formatCurrency(p.nominal)}
                            </td>
                            <td className="table-cell text-center">
                              <span className="badge badge-info">
                                {p.metode_bayar || '—'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200/70 mt-12 py-6">
        <div className="container mx-auto px-4 text-center text-sm text-slate-500">
          <p>© {new Date().getFullYear()} TPQ Futuhil Hidayah Wal Hikmah - Santri Qiroati</p>
        </div>
      </footer>
    </div>
  );
}
