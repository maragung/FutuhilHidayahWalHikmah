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
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-green-100">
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
              className="text-green-600 hover:text-green-700 font-medium text-sm"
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
        {/* Kartu Ajakan Utama */}
        <div className="card text-center py-12 px-6 mb-8">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-5">
            <svg className="w-10 h-10 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h2 className="text-3xl font-bold text-gray-800 mb-3">
            Selamat Datang di {settings.nama_tpq}
          </h2>
          <p className="text-gray-600 max-w-2xl mx-auto mb-8">
            Ingin mengetahui status pembayaran SPP santri? Cukup masukkan NIK santri pada
            halaman Cek Pembayaran untuk melihat rincian status bulanan secara cepat dan mudah.
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-3">
            <Link
              href="/cek-pembayaran"
              className="btn-primary inline-flex items-center justify-center gap-2 px-6 py-3 text-base"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              Cek Status Pembayaran SPP
            </Link>
            <Link
              href="/kotak-saran"
              className="btn-secondary inline-flex items-center justify-center gap-2 px-6 py-3 text-base"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
              </svg>
              Sampaikan Saran
            </Link>
          </div>
        </div>

        {/* Kartu Info Layanan */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="card">
            <div className="flex items-center gap-2 mb-2">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: warnaNonSubsidi }}></span>
              <h3 className="font-semibold text-gray-800 text-sm">Cek Pembayaran</h3>
            </div>
            <p className="text-sm text-gray-500">
              Lihat status lunas SPP tiap bulan lengkap dengan riwayat pembayaran.
            </p>
          </div>
          <div className="card">
            <div className="flex items-center gap-2 mb-2">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: warnaSubsidi }}></span>
              <h3 className="font-semibold text-gray-800 text-sm">Kategori Santri</h3>
            </div>
            <p className="text-sm text-gray-500">
              Warna biru menandakan santri subsidi dan warna hijau santri non subsidi.
            </p>
          </div>
          <div className="card">
            <div className="flex items-center gap-2 mb-2">
              <svg className="w-4 h-4 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
              </svg>
              <h3 className="font-semibold text-gray-800 text-sm">Kotak Saran</h3>
            </div>
            <p className="text-sm text-gray-500">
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
