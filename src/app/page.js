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
    <div className="animate-fade-in min-h-screen bg-gradient-to-br from-green-50 to-green-100">
      {/* Header */}
      <header className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-green-600 rounded-full flex items-center justify-center">
                <span className="text-white text-xl font-bold">ف</span>
              </div>
              <div>
                <h1 className="text-xl font-bold text-green-800">{settings.nama_tpq}</h1>
                <p className="text-sm text-gray-500">Wal Hikmah - Santri Qiroati</p>
              </div>
            </div>
            <Link
              href="/admin/login"
              className="text-green-600 hover:text-green-700 font-medium text-sm border border-green-200 hover:border-green-300 rounded-lg px-3 py-1.5 transition-colors"
            >
              Login Admin
            </Link>
          </div>
        </div>
      </header>

      {/* Navigation Bar */}
      <nav className="bg-green-700">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-center gap-6 py-2.5 text-sm">
            <Link href="/" className="text-white font-medium hover:text-green-200 transition-colors">
              Beranda
            </Link>
            <Link href="/cek-pembayaran" className="text-green-200 hover:text-white transition-colors">
              Cek Pembayaran
            </Link>
            <Link href="/kotak-saran" className="text-green-200 hover:text-white transition-colors">
              Kotak Saran
            </Link>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-br from-green-600 to-green-800 rounded-2xl shadow-lg px-6 py-14 sm:py-16 mb-10 text-center">
          {/* Dekorasi latar belakang */}
          <div className="absolute -top-20 -right-20 w-56 h-56 bg-white/10 rounded-full pointer-events-none"></div>
          <div className="absolute -bottom-24 -left-20 w-64 h-64 bg-white/5 rounded-full pointer-events-none"></div>

          <div className="relative">
            <div className="w-16 h-16 bg-white/15 rounded-2xl flex items-center justify-center mx-auto mb-5">
              <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.247m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.247" />
              </svg>
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold text-white mb-3">
              Selamat Datang di {settings.nama_tpq}
            </h2>
            <p className="text-green-100 max-w-2xl mx-auto mb-8 text-base sm:text-lg">
              Ingin mengetahui status pembayaran SPP santri? Cukup masukkan NIK santri pada
              halaman Cek Pembayaran untuk melihat rincian status bulanan secara cepat dan mudah.
            </p>
            <div className="flex flex-col sm:flex-row justify-center gap-3">
              <Link
                href="/cek-pembayaran"
                className="inline-flex items-center justify-center gap-2 bg-white text-green-700 hover:bg-green-50 font-semibold px-6 py-3 rounded-lg shadow-sm transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                Cek Status Pembayaran SPP
              </Link>
              <Link
                href="/kotak-saran"
                className="inline-flex items-center justify-center gap-2 border-2 border-white/40 text-white hover:bg-white/10 hover:border-white/60 font-semibold px-6 py-3 rounded-lg transition-colors"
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
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="card hover:shadow-md transition-shadow">
            <div className="bg-green-100 rounded-lg p-3 w-fit mb-4">
              <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
              </svg>
            </div>
            <h3 className="font-semibold text-gray-800 mb-1">Cek Pembayaran</h3>
            <p className="text-sm text-gray-600">
              Lihat status lunas SPP tiap bulan lengkap dengan riwayat pembayaran.
            </p>
          </div>
          <div className="card hover:shadow-md transition-shadow">
            <div className="bg-green-100 rounded-lg p-3 w-fit mb-4">
              <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
              </svg>
            </div>
            <h3 className="font-semibold text-gray-800 mb-1">Kategori Santri</h3>
            <p className="text-sm text-gray-600">
              Warna <span className="inline-block w-2.5 h-2.5 rounded-full mx-0.5 align-middle" style={{ backgroundColor: warnaSubsidi }}></span> biru menandakan santri subsidi dan warna <span className="inline-block w-2.5 h-2.5 rounded-full mx-0.5 align-middle" style={{ backgroundColor: warnaNonSubsidi }}></span> hijau santri non subsidi.
            </p>
          </div>
          <div className="card hover:shadow-md transition-shadow">
            <div className="bg-green-100 rounded-lg p-3 w-fit mb-4">
              <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
              </svg>
            </div>
            <h3 className="font-semibold text-gray-800 mb-1">Kotak Saran</h3>
            <p className="text-sm text-gray-600">
              Sampaikan saran, kritik, atau pertanyaan untuk pengurus TPQ.
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-gray-100 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <p className="text-center text-gray-500 text-sm">
            © {new Date().getFullYear()} TPQ Futuhil Hidayah Wal Hikmah. Semua hak dilindungi.
          </p>
        </div>
      </footer>
    </div>
  );
}
