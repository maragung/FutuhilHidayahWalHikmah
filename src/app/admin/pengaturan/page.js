'use client';

import { useState, useEffect } from 'react';
import { SkeletonForm } from '@/components/SkeletonLoader';
import { can } from '@/lib/policy';

export default function PengaturanPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pin, setPin] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  const settingsConfig = [
    { key: 'nama_tpq', label: 'Nama TPQ', type: 'text', placeholder: 'Nama TPQ' },
    { key: 'nominal_spp_non_subsidi', label: 'Biaya SPP Non Subsidi (Rp)', type: 'number', placeholder: '40000' },
    { key: 'nominal_spp_subsidi', label: 'Biaya SPP Subsidi (Rp)', type: 'number', placeholder: '30000' },
    { key: 'warna_non_subsidi', label: 'Warna Santri Non Subsidi', type: 'color', placeholder: '#04B816' },
    { key: 'warna_subsidi', label: 'Warna Santri Subsidi', type: 'color', placeholder: '#045EB8' },
    { key: 'tahun_mulai_pembukuan', label: 'Mulai Tahun Pembukuan', type: 'number', placeholder: String(new Date().getFullYear()), hint: 'Tahun mulai pembukuan menentukan rentang tahun di laporan/jurnal/pembayaran SPP' },
    { key: 'alamat_tpq', label: 'Alamat TPQ', type: 'textarea', placeholder: 'Alamat lengkap TPQ' },
    { key: 'no_telp_tpq', label: 'No. Telepon TPQ', type: 'text', placeholder: '08xxxxxxxxxx' },
  ];

  useEffect(() => {
    fetchSettings();
    fetchCurrentUser();
  }, []);

  const fetchCurrentUser = async () => {
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setCurrentUser(data.user);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSettings = async () => {
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch('/api/pengaturan', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setSettings(data.data || {});
      }
    } catch (err) {
      setError('Gagal memuat pengaturan');
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  const handleSaveClick = () => {
    setShowPinModal(true);
    setPin('');
  };

  const handleSave = async () => {
    if (!pin) {
      setError('PIN wajib diisi');
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch('/api/pengaturan', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ settings, pin })
      });

      const data = await res.json();

      if (data.success) {
        setSuccess('Pengaturan berhasil disimpan!');
        setShowPinModal(false);
        setPin('');
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menyimpan pengaturan');
    } finally {
      setSaving(false);
    }
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0
    }).format(amount || 0);
  };

  // Check access — guard via policy terpusat (can), selaras dengan menu sidebar
  if (currentUser && !can(currentUser.akses, 'pengaturan', 'view', currentUser.jabatan)) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-slate-900">Akses Terbatas</h2>
        <p className="text-slate-500 mt-2">Anda tidak memiliki izin untuk membuka halaman Pengaturan</p>
      </div>
    );
  }

  if (loading) {
    return <SkeletonForm fields={6} />;
  }

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Pengaturan</h1>
          <p className="page-subtitle">Konfigurasi sistem TPQ</p>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 flex items-start justify-between gap-2">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-rose-500 hover:text-rose-700 flex-shrink-0" aria-label="Tutup">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {success && (
        <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg text-primary-700 flex items-start justify-between gap-2">
          <span>{success}</span>
          <button onClick={() => setSuccess('')} className="text-primary-500 hover:text-primary-700 flex-shrink-0" aria-label="Tutup">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pengaturan Umum */}
        <div className="lg:col-span-2 card animate-fade-in">
          <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
            <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            Pengaturan Umum
          </h3>
          <div className="space-y-4">
            {settingsConfig.map(config => (
              <div key={config.key}>
                <label className="input-label" htmlFor={`setting-${config.key}`}>
                  {config.label}
                </label>
                {config.type === 'textarea' ? (
                  <textarea
                    id={`setting-${config.key}`}
                    value={settings[config.key] || ''}
                    onChange={(e) => handleChange(config.key, e.target.value)}
                    placeholder={config.placeholder}
                    rows={3}
                    className="input-field"
                  />
                ) : config.type === 'color' ? (
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      aria-label={config.label}
                      value={settings[config.key] || config.placeholder}
                      onChange={(e) => handleChange(config.key, e.target.value)}
                      className="h-11 w-16 p-1 border-2 border-slate-200 rounded-lg cursor-pointer bg-white shadow-sm"
                    />
                    <input
                      id={`setting-${config.key}`}
                      type="text"
                      value={settings[config.key] || ''}
                      onChange={(e) => handleChange(config.key, e.target.value)}
                      placeholder={config.placeholder}
                      className="input-field"
                    />
                  </div>
                ) : (
                  <input
                    id={`setting-${config.key}`}
                    type={config.type}
                    value={settings[config.key] || ''}
                    onChange={(e) => handleChange(config.key, e.target.value)}
                    placeholder={config.placeholder}
                    className="input-field"
                  />
                )}
                {config.hint && <p className="help-text">{config.hint}</p>}
              </div>
            ))}

            {settings.nominal_spp_non_subsidi && settings.nominal_spp_subsidi && (
              <div className="p-3 bg-sky-50 rounded-lg border border-sky-100">
                <p className="text-sm text-sky-700">
                  SPP Non Subsidi: <span className="font-bold">{formatCurrency(settings.nominal_spp_non_subsidi)}</span>
                </p>
                <p className="text-sm text-sky-700 mt-1">
                  SPP Subsidi: <span className="font-bold">{formatCurrency(settings.nominal_spp_subsidi)}</span>
                </p>
              </div>
            )}

            <button
              onClick={handleSaveClick}
              className="btn-primary w-full inline-flex items-center justify-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
              </svg>
              Simpan Pengaturan
            </button>
          </div>
        </div>

        {/* Informasi */}
        <div className="space-y-4">
          <div className="card bg-gradient-to-br from-amber-50 to-orange-50 border-amber-200 animate-fade-in">
            <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
              <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Informasi
            </h3>
            <ul className="text-sm text-slate-700 space-y-2">
              <li className="flex items-start gap-2">
                <svg className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>Simpan pengaturan memerlukan verifikasi PIN akun Anda</span>
              </li>
              <li className="flex items-start gap-2">
                <svg className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>Perubahan nominal SPP hanya berlaku untuk pembayaran baru</span>
              </li>
              <li className="flex items-start gap-2">
                <svg className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>Warna digunakan untuk membedakan status subsidi santri</span>
              </li>
            </ul>
          </div>

          <div className="card bg-gradient-to-br from-sky-50 to-indigo-50 border-sky-200 animate-fade-in">
            <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
              <svg className="w-5 h-5 text-sky-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              PIN Akun
            </h3>
            <p className="text-sm text-slate-600 mb-3">
              PIN digunakan untuk verifikasi setiap transaksi. Ubah PIN melalui halaman <strong>Akun</strong>.
            </p>
            <a
              href="/admin/akun"
              className="btn-secondary w-full text-center text-sm inline-flex items-center justify-center gap-1.5"
            >
              Ke Halaman Akun
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </a>
          </div>
        </div>
      </div>

      {/* Notifikasi Email — tampil sesuai izin modul notifikasi_email */}
      {currentUser && can(currentUser.akses, 'notifikasi_email', 'view', currentUser.jabatan) && (
        <div className="card bg-gradient-to-br from-purple-50 to-indigo-50 border-purple-200 animate-fade-in">
          <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
            <svg className="w-5 h-5 text-purple-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            Notifikasi Email
          </h3>
          <p className="text-sm text-slate-600 mb-3">Kelola server email utama & cadangan, lihat log pengiriman, dan export laporan.</p>
          <a href="/admin/notifikasi-email" className="btn-secondary w-full text-center text-sm inline-flex items-center justify-center gap-1.5">
            Kelola Server Email
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </a>
        </div>
      )}

      {/* PIN Modal */}
      {showPinModal && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 className="text-lg font-semibold text-slate-900 mb-4">Verifikasi PIN</h3>
            <p className="text-slate-600 mb-4">Masukkan PIN untuk menyimpan perubahan pengaturan.</p>
            <label className="input-label" htmlFor="pin-pengaturan">PIN Anda untuk konfirmasi</label>
            <input
              id="pin-pengaturan"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Masukkan PIN Anda (6 digit)"
              className="input-field mb-4"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={() => { setShowPinModal(false); setPin(''); }}
                className="btn-secondary flex-1"
              >
                Batal
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !pin}
                className="btn-primary flex-1 inline-flex items-center justify-center gap-2"
              >
                {saving ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Menyimpan...
                  </>
                ) : 'Konfirmasi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
