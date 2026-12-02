'use client';

import { useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
// Policy RBAC murni (client-safe, tanpa import DB)
import { can, MODULES, ROLE_DEFAULTS } from '@/lib/policy';

// Daftar menu sidebar beserta modul policy-nya dan kelompok menunya.
// modul null berarti menu selalu tampil untuk pengguna yang sudah login
// (dashboard, riwayat notifikasi milik sendiri, dan akun).
const ALL_MENUS = [
  { href: '/admin/dashboard', label: 'Dashboard', group: 'Utama', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6', modul: null },
  { href: '/admin/prestasi-santri', label: 'Buku Prestasi Santri', group: 'Kesiswaan', icon: 'M12 6.253v13m0-13C10.832 5.483 8.99 5 7 5c-1.99 0-3.832.483-5 1.253v13C3.168 18.483 5.01 18 7 18c1.99 0 3.832.483 5 1.253m0-13C13.168 5.483 15.01 5 17 5c1.99 0 3.832.483 5 1.253v13C20.832 18.483 18.99 18 17 18c-1.99 0-3.832.483-5 1.253', modul: 'prestasi' },
  { href: '/admin/bayar', label: 'Bayar SPP', group: 'Keuangan', icon: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z', modul: 'bayar_spp' },
  { href: '/admin/santri', label: 'Data Santri', group: 'Kesiswaan', icon: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z', modul: 'santri' },
  { href: '/admin/absensi', label: 'Absensi', group: 'Kesiswaan', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4', modul: 'absensi' },
  { href: '/admin/alumni', label: 'Alumni / Lulus', group: 'Kesiswaan', icon: 'M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222', modul: 'alumni' },
  { href: '/admin/infak', label: 'Infak/Sedekah', group: 'Keuangan', icon: 'M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z', modul: 'infak' },
  { href: '/admin/jurnal', label: 'Jurnal Kas', group: 'Keuangan', icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', modul: 'jurnal' },
  { href: '/admin/cleanup-jurnal', label: 'Cleanup Jurnal', group: 'Keuangan', icon: 'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16', modul: 'cleanup_jurnal' },
  { href: '/admin/dana', label: 'Keuangan', group: 'Keuangan', icon: 'M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z', modul: 'keuangan_ringkasan' },
  { href: '/admin/saran', label: 'Kotak Saran', group: 'Komunikasi', icon: 'M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z', modul: 'saran' },
  { href: '/admin/laporan', label: 'Laporan/Export', group: 'Keuangan', icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', modul: 'laporan' },
  { href: '/admin/impor', label: 'Impor Data Historis', group: 'Keuangan', icon: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12', modul: 'impor_data' },
  { href: '/admin/notifikasi', label: 'Notifikasi', group: 'Komunikasi', icon: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9', modul: null },
  { href: '/admin/notifikasi-email', label: 'Notifikasi Email', group: 'Komunikasi', icon: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z', modul: 'notifikasi_email' },
  { href: '/admin/pembayaran-lain', label: 'Pembayaran Lain', group: 'Keuangan', icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4', modul: 'pembayaran_lain' },
  { href: '/admin/santri/tambah', label: 'Pendaftaran Santri', group: 'Kesiswaan', icon: 'M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z', modul: 'santri' },
  { href: '/admin/pengeluaran', label: 'Pengeluaran', group: 'Keuangan', icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z', modul: 'pengeluaran' },
  { href: '/admin/pengaturan', label: 'Pengaturan', group: 'Sistem', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z', modul: 'pengaturan' },
  { href: '/admin/akun', label: 'Akun', group: 'Sistem', icon: 'M5.121 17.804A8.966 8.966 0 0112 15c2.03 0 3.904.672 5.412 1.804M15 11a3 3 0 11-6 0 3 3 0 016 0z', modul: null },
  { href: '/admin/kelola-admin', label: 'Kelola Admin', group: 'Sistem', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z', modul: 'kelola_admin' },
];

// Urutan kelompok menu di sidebar
const GROUP_ORDER = ['Utama', 'Kesiswaan', 'Keuangan', 'Komunikasi', 'Sistem'];

// Guard konfigurasi (hanya dev): modul menu harus terdaftar di policy agar typo terdeteksi dini
if (process.env.NODE_ENV !== 'production') {
  ALL_MENUS.forEach((item) => {
    if (item.modul && Array.isArray(MODULES) && !MODULES.includes(item.modul)) {
      console.warn(`Modul menu '${item.modul}' belum terdaftar di @/lib/policy`);
    }
  });
}

export default function AdminLayout({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Halaman login tidak boleh ikut ter-block oleh layout admin
    if (pathname === '/admin/login') {
      setLoading(false);
      return;
    }

    const token = localStorage.getItem('auth_token');
    const userData = localStorage.getItem('admin_data');

    if (!token || !userData) {
      setLoading(false);
      if (pathname !== '/admin/login') router.push('/admin/login');
      return;
    }

    try {
      setUser(JSON.parse(userData));
    } catch (e) {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('admin_data');
      if (pathname !== '/admin/login') router.push('/admin/login');
      return;
    } finally {
      setLoading(false);
    }
  }, [router, pathname]);

  // Hak akses efektif: bila user.akses kosong (data login lama),
  // gunakan default jabatan dari policy (ROLE_DEFAULTS).
  const aksesEfektif = user?.akses ?? ROLE_DEFAULTS?.[user?.jabatan] ?? null;

  // Filter menu berdasarkan policy can() — pengganti daftar path hardcode per jabatan.
  const menuItems = ALL_MENUS.filter(
    (item) => !item.modul || can(aksesEfektif, item.modul, 'view', user?.jabatan)
  );

  // Kelompokkan menu sesuai urutan GROUP_ORDER, abaikan kelompok kosong
  const groupedMenus = GROUP_ORDER.map((group) => ({
    group,
    items: menuItems.filter((item) => item.group === group),
  })).filter((g) => g.items.length > 0);

  // Judul halaman aktif untuk topbar (dicocokkan dari pathname)
  const activeMenu = menuItems.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );

  // Pengalihan paling aman: bila halaman aktif tidak diizinkan,
  // arahkan ke menu pertama yang diizinkan (umumnya Dashboard), bukan hardcode per jabatan.
  useEffect(() => {
    if (loading || pathname === '/admin/login' || !user) return;

    const diizinkan = menuItems.some(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    );
    if (!diizinkan && menuItems.length > 0) {
      router.push(menuItems[0].href);
    }
  }, [loading, pathname, router, user, menuItems]);

  // Aksesibilitas: tombol Escape menutup sidebar mobile
  useEffect(() => {
    if (!sidebarOpen) return;
    const handleEscape = (e) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [sidebarOpen]);

  // Render halaman login tanpa chrome admin (sidebar/topbar)
  if (pathname === '/admin/login') {
    return children;
  }

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error(err);
    }
    localStorage.removeItem('auth_token');
    localStorage.removeItem('admin_data');
    router.push('/admin/login');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="relative w-12 h-12 mx-auto mb-4">
            <div className="absolute inset-0 rounded-full bg-primary-500/20 animate-ping" aria-hidden="true"></div>
            <div className="relative w-12 h-12 rounded-full bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center shadow-lg shadow-primary-600/30">
              <span className="text-white text-xl font-bold">ف</span>
            </div>
          </div>
          <p className="text-sm font-medium text-slate-500">Memuat...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Sidebar Overlay (Mobile) */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-40 lg:hidden animate-fade-in"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed top-0 left-0 z-50 h-full w-64 bg-slate-900 bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border-r border-white/5 transition-transform duration-300 ease-out
        lg:translate-x-0 lg:z-30
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="p-4 border-b border-white/5">
            <Link href="/admin/dashboard" className="flex items-center gap-3 group">
              <div className="flex-shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-primary-400 to-primary-700 flex items-center justify-center shadow-lg shadow-primary-600/30 group-hover:scale-105 transition-transform duration-200">
                <span className="text-white text-lg font-bold">ف</span>
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-bold text-white truncate tracking-tight">TPQ Futuhil</h1>
                <p className="text-[11px] text-slate-400 truncate">Hidayah Wal Hikmah</p>
              </div>
            </Link>
          </div>

          {/* Menu */}
          <nav role="navigation" aria-label="Menu utama" className="sidebar-scroll flex-1 overflow-y-auto px-3 pb-3">
            {groupedMenus.map(({ group, items }) => (
              <div key={group}>
                <div className="sidebar-group-label">{group}</div>
                <div className="space-y-1">
                  {items.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setSidebarOpen(false)}
                      aria-current={pathname === item.href ? 'page' : undefined}
                      className={`sidebar-link ${pathname === item.href ? 'sidebar-link-active' : ''}`}
                    >
                      <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                      </svg>
                      <span className="truncate">{item.label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          {/* User Info */}
          <div className="p-3 border-t border-white/5">
            <div className="rounded-xl bg-white/5 p-3">
              <div className="flex items-center gap-3 mb-3">
                <div className="flex-shrink-0 w-9 h-9 rounded-full bg-gradient-to-br from-primary-400 to-primary-700 flex items-center justify-center shadow-md shadow-primary-600/30">
                  <span className="text-white text-sm font-bold uppercase">
                    {user?.nama_lengkap?.charAt(0) || 'A'}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{user?.nama_lengkap}</p>
                  <p className="text-xs text-slate-400 truncate">{user?.jabatan}</p>
                </div>
              </div>
              <button
                onClick={handleLogout}
                aria-label="Logout"
                className="w-full flex items-center justify-center gap-2 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 py-2 rounded-lg transition-colors text-sm font-medium"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
                <span>Logout</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Konten Utama */}
      <div className="lg:pl-64 flex flex-col min-h-screen">
        {/* Topbar */}
        <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-md border-b border-slate-200/70">
          <div className="flex items-center justify-between h-16 px-4 lg:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setSidebarOpen(true)}
                aria-label="Buka menu"
                aria-expanded={sidebarOpen}
                className="lg:hidden p-2 -ml-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
              <div className="lg:hidden flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary-400 to-primary-700 flex items-center justify-center shadow-md shadow-primary-600/30">
                  <span className="text-white text-sm font-bold">ف</span>
                </div>
                <span className="font-bold text-slate-900 tracking-tight">TPQ Futuhil</span>
              </div>
              <h2 className="hidden lg:block text-sm font-semibold text-slate-700 truncate" aria-live="polite">
                {activeMenu?.label || 'Admin'}
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden lg:flex items-center gap-2.5 pl-3 border-l border-slate-200">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary-400 to-primary-700 flex items-center justify-center shadow-sm shadow-primary-600/30">
                  <span className="text-white text-xs font-bold uppercase">
                    {user?.nama_lengkap?.charAt(0) || 'A'}
                  </span>
                </div>
                <div className="max-w-[160px]">
                  <p className="text-sm font-semibold text-slate-800 truncate">{user?.nama_lengkap}</p>
                  <p className="text-[11px] text-slate-400 truncate">{user?.jabatan}</p>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="p-4 lg:p-6 lg:px-8 flex-1 w-full max-w-7xl mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
