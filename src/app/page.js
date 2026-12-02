'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { safeHexColor } from '@/lib/color';

export default function Home() {
  // Hanya pengaturan tampilan (nama & warna) yang dibutuhkan beranda.
  // Form cek pembayaran dipusatkan di /cek-pembayaran agar tidak ada dua
  // implementasi captcha yang bisa saling menyimpang.
  const [settings, setSettings] = useState({
    nama_tpq: 'TPQ Futuhil Hidayah',
    warna_non_subsidi: '#04B816',
    warna_subsidi: '#045EB8',
  });

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const res = await fetch('/api/publik/pengaturan', { cache: 'no-store' });
        const result = await res.json();
        if (result.success) setSettings((prev) => ({ ...prev, ...result.data }));
      } catch {}
    };
    loadSettings();
  }, []);

  const warnaNonSubsidi = safeHexColor(settings.warna_non_subsidi, '#04B816');
  const warnaSubsidi = safeHexColor(settings.warna_subsidi, '#045EB8');

  return (
    <div className="animate-fade-in min-h-screen bg-slate-50">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-sm border-b border-slate-200/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-gradient-to-br from-primary-500 to-primary-700 rounded-2xl flex items-center justify-center shadow-md shadow-primary-600/25">
                <span className="text-white text-lg font-bold">ف</span>
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-slate-900">{settings.nama_tpq}</h1>
                <p className="text-xs sm:text-sm text-slate-500">Wal Hikmah - Santri Qiroati</p>
              </div>
            </div>
            <nav className="flex flex-wrap items-center gap-1.5">
              <Link href="/" className="px-3 py-1.5 rounded-lg text-sm font-medium text-primary-700 bg-primary-50">
                Beranda
              </Link>
              <Link href="/cek-pembayaran" className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors">
                Cek Pembayaran
              </Link>
              <Link href="/kotak-saran" className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors">
                Kotak Saran
              </Link>
              <Link href="/admin/login" className="px-3 py-1.5 rounded-lg text-sm font-medium text-primary-700 border border-primary-200 hover:border-primary-400 hover:bg-primary-50 transition-colors">
                Login Admin
              </Link>
            </nav>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-br from-primary-700 via-teal-800 to-primary-950 rounded-2xl shadow-lg px-6 py-16 sm:py-24 mb-10 text-center">
          {/* Dekorasi latar belakang */}
          <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-white/10 blur-3xl"></div>
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 -left-16 w-80 h-80 rounded-full bg-white/5 blur-3xl"></div>

          <div className="relative">
            <div className="w-16 h-16 bg-white/15 ring-1 ring-white/25 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.247m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.247" />
              </svg>
            </div>
            <h2 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight mb-4">
              Selamat Datang di {settings.nama_tpq}
            </h2>
            <p className="text-primary-100 max-w-2xl mx-auto mb-8 text-base sm:text-lg leading-relaxed">
              Ingin mengetahui status pembayaran SPP santri? Cukup masukkan NIK santri pada
              halaman Cek Pembayaran untuk melihat rincian status bulanan secara cepat dan mudah.
            </p>
            <div className="flex flex-col sm:flex-row justify-center gap-3">
              <Link
                href="/cek-pembayaran"
                className="btn-primary bg-white text-primary-700 hover:bg-primary-50 font-semibold px-6 py-3"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                Cek Status Pembayaran SPP
              </Link>
              <Link
                href="/kotak-saran"
                className="inline-flex items-center justify-center gap-2 ring-1 ring-white/30 hover:ring-white/60 text-white hover:bg-white/10 font-semibold px-6 py-3 rounded-lg transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                </svg>
                Sampaikan Saran
              </Link>
            </div>
          </div>
        </section>

        {/* Kartu Info Layanan */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div className="card card-hover">
            <div className="icon-tile bg-primary-100 text-primary-600 mb-4">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
              </svg>
            </div>
            <h3 className="font-semibold text-slate-800 mb-1">Cek Pembayaran</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Lihat status lunas SPP tiap bulan lengkap dengan riwayat pembayaran.
            </p>
          </div>
          <div className="card card-hover">
            <div className="icon-tile bg-primary-100 text-primary-600 mb-4">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
              </svg>
            </div>
            <h3 className="font-semibold text-slate-800 mb-1">Kategori Santri</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Warna <span className="inline-block w-2.5 h-2.5 rounded-full mx-0.5 align-middle" style={{ backgroundColor: warnaSubsidi }}></span> biru menandakan santri subsidi dan warna <span className="inline-block w-2.5 h-2.5 rounded-full mx-0.5 align-middle" style={{ backgroundColor: warnaNonSubsidi }}></span> hijau santri non subsidi.
            </p>
          </div>
          <div className="card card-hover">
            <div className="icon-tile bg-primary-100 text-primary-600 mb-4">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
              </svg>
            </div>
            <h3 className="font-semibold text-slate-800 mb-1">Kotak Saran</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sampaikan saran, kritik, atau pertanyaan untuk pengurus TPQ.
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200/70 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <p className="text-center text-slate-500 text-sm">
            © {new Date().getFullYear()} TPQ Futuhil Hidayah Wal Hikmah. Semua hak dilindungi.
          </p>
        </div>
      </footer>
    </div>
  );
}
