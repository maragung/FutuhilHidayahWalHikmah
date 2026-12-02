'use client';

import { useState, useEffect, useCallback } from 'react';
import { SkeletonForm } from '@/components/SkeletonLoader';

export default function AkunPage() {
  const [user, setUser] = useState(null);
  const [loadingUser, setLoadingUser] = useState(true);

  // QR / Deep-link state
  const [loginPassword, setLoginPassword] = useState('');
  const [qrPassword, setQrPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [deepLink, setDeepLink] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');

  // Profile edit state
  const [editMode, setEditMode] = useState(false);
  const [editData, setEditData] = useState({ username: '', nama_lengkap: '', email: '', terima_email_perubahan: false });
  const [editError, setEditError] = useState('');
  const [editSuccess, setEditSuccess] = useState('');
  const [editLoading, setEditLoading] = useState(false);

  // Password change state
  const [showChangePwd, setShowChangePwd] = useState(false);
  const [pwdData, setPwdData] = useState({ password: '', konfirmasi: '' });
  const [pwdPin, setPwdPin] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [pwdLoading, setPwdLoading] = useState(false);
  // Toggle tampil/sembunyi password (hanya visual)
  const [showPassword, setShowPassword] = useState(false);

  // PIN change state
  const [showChangePin, setShowChangePin] = useState(false);
  const [pinSetup, setPinSetup] = useState({ password: '', newPin: '', confirmPin: '' });
  const [pinError, setPinError] = useState('');
  const [pinSuccess, setPinSuccess] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [hasPin, setHasPin] = useState(null);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null);

  const fetchUser = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) {
        const currentUser = data.user || data.data || null;
        if (!currentUser) return;
        setUser(currentUser);
        setEditData({
          username: currentUser.username || '',
          nama_lengkap: currentUser.nama_lengkap || '',
          email: currentUser.email || '',
          terima_email_perubahan: Boolean(currentUser.terima_email_perubahan),
        });
        const stored = JSON.parse(localStorage.getItem('admin_data') || '{}');
        localStorage.setItem('admin_data', JSON.stringify({ ...stored, ...currentUser }));
      }
    } catch {
      setError('Gagal memuat data akun');
    } finally {
      setLoadingUser(false);
    }
  }, []);

  useEffect(() => { fetchUser(); }, [fetchUser]);

  const fetchHasPin = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch('/api/admin/pin', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) setHasPin(data.has_pin);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { fetchHasPin(); }, [fetchHasPin]);

  const handleSetPin = async () => {
    if (!pinSetup.password) { setPinError('Password akun wajib diisi'); return; }
    if (!pinSetup.newPin) { setPinError('PIN baru wajib diisi'); return; }
    if (!/^\d{6}$/.test(pinSetup.newPin)) { setPinError('PIN harus tepat 6 digit angka'); return; }
    if (pinSetup.newPin !== pinSetup.confirmPin) { setPinError('Konfirmasi PIN tidak cocok'); return; }

    setPinError(''); setPinSuccess('');
    setPinLoading(true);
    try {
      const token = getToken();
      const res = await fetch('/api/admin/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: pinSetup.password, new_pin: pinSetup.newPin }),
      });
      const data = await res.json();
      if (data.success) {
        setPinSuccess('PIN berhasil diperbarui!');
        setShowChangePin(false);
        setPinSetup({ password: '', newPin: '', confirmPin: '' });
        setHasPin(true);
      } else {
        setPinError(data.pesan || 'Gagal memperbarui PIN');
      }
    } catch { setPinError('Terjadi kesalahan'); }
    finally { setPinLoading(false); }
  };

  // === QR / DEEP LINK ===
  const handleLoginApp = async () => {
    setError(''); setSuccess('');
    setLoading(true);
    try {
      const token = getToken();
      const resMe = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
      const me = await resMe.json();
      if (!me.success) { setError('Gagal mengambil data akun'); return; }
      const currentUsername = me.user?.username || me.data?.username;
      if (!currentUsername) { setError('Username tidak ditemukan'); return; }

      const res = await fetch('/api/auth/app-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: currentUsername, password: loginPassword }),
      });
      const data = await res.json();
      if (!data.success) { setError(data.pesan || 'Password tidak valid'); return; }

      setDeepLink(data.data.deep_link);
      setSuccess('Password valid. Buka tautan di bawah atau scan QR untuk login.');
      window.location.href = data.data.deep_link;
    } catch { setError('Gagal memproses login app'); }
    finally { setLoading(false); }
  };

  const handleGenerateQr = async () => {
    setError(''); setSuccess('');
    setQrLoading(true);
    try {
      const token = getToken();
      const res = await fetch('/api/auth/qr-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: qrPassword }),
      });
      const data = await res.json();
      if (!data.success) { setError(data.pesan || 'Password tidak valid'); return; }

      setQrDataUrl(data.data.qr_data_url);
      setSuccess(`QR login berhasil dibuat. Server: ${data.data.server_url}`);
    } catch { setError('Gagal membuat QR login'); }
    finally { setQrLoading(false); }
  };

  // === PROFILE EDIT ===
  const handleSaveProfile = async () => {
    if (!editData.username || !editData.nama_lengkap || !editData.email) {
      setEditError('Username, nama, dan email wajib diisi'); return;
    }
    setEditError(''); setEditSuccess('');
    setEditLoading(true);
    try {
      const userId = user?.id || JSON.parse(localStorage.getItem('admin_data') || '{}')?.id;
      if (!userId) {
        setEditError('Data akun tidak lengkap, silakan login ulang');
        return;
      }
      const token = getToken();
      const res = await fetch(`/api/admin/${userId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          username: editData.username,
          nama_lengkap: editData.nama_lengkap,
          email: editData.email,
          terima_email_perubahan: Boolean(editData.terima_email_perubahan),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setEditSuccess('Profil berhasil diperbarui');
        setEditMode(false);
        fetchUser();
      } else {
        setEditError(data.pesan || 'Gagal memperbarui profil');
      }
    } catch { setEditError('Terjadi kesalahan'); }
    finally { setEditLoading(false); }
  };

  // === GANTI PASSWORD ===
  const handleChangePassword = async () => {
    if (!pwdData.password || pwdData.password.length < 6) {
      setPwdError('Password minimal 6 karakter'); return;
    }
    if (pwdData.password !== pwdData.konfirmasi) {
      setPwdError('Konfirmasi password tidak cocok'); return;
    }
    if (!pwdPin) { setPwdError('PIN wajib diisi'); return; }

    setPwdError(''); setPwdSuccess('');
    setPwdLoading(true);
    try {
      const token = getToken();
      const userId = user?.id || JSON.parse(localStorage.getItem('admin_data') || '{}')?.id;
      if (!userId) {
        setPwdError('Data akun tidak lengkap, silakan login ulang');
        return;
      }
      const res = await fetch(`/api/admin/${userId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: pwdData.password, verify_pin: pwdPin }),
      });
      const data = await res.json();
      if (data.success) {
        setPwdSuccess('Password berhasil diubah');
        setShowChangePwd(false);
        setPwdData({ password: '', konfirmasi: '' });
        setPwdPin('');
      } else {
        setPwdError(data.pesan || 'Gagal mengubah password');
      }
    } catch { setPwdError('Terjadi kesalahan'); }
    finally { setPwdLoading(false); }
  };

  if (loadingUser) {
    return <SkeletonForm fields={6} />;
  }

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Akun</h1>
          <p className="page-subtitle">Kelola profil, keamanan, dan login ke aplikasi Android</p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 flex items-start justify-between gap-2">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-rose-500 hover:text-rose-700 flex-shrink-0" aria-label="Tutup">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
      {success && (
        <div className="p-3 bg-primary-50 border border-primary-200 rounded-lg text-primary-700 flex items-start justify-between gap-2">
          <span>{success}</span>
          <button onClick={() => setSuccess('')} className="text-primary-500 hover:text-primary-700 flex-shrink-0" aria-label="Tutup">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* === PROFIL === */}
        <div className="card space-y-4 animate-fade-in">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">Profil Akun</h3>
            <button
              onClick={() => { setEditMode(!editMode); setEditError(''); setEditSuccess(''); }}
              className="text-sm text-sky-600 hover:underline font-medium"
            >
              {editMode ? 'Batal' : 'Edit'}
            </button>
          </div>

          {editSuccess && <div className="p-2 bg-primary-50 border border-primary-200 rounded-lg text-primary-700 text-sm">{editSuccess}</div>}
          {editError && <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm">{editError}</div>}

          {editMode ? (
            <div className="space-y-3">
              <div>
                <label className="input-label" htmlFor="edit-username">Username</label>
                <input
                  id="edit-username"
                  type="text"
                  value={editData.username}
                  onChange={(e) => setEditData({ ...editData, username: e.target.value.toLowerCase() })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="input-label" htmlFor="edit-nama">Nama Lengkap</label>
                <input
                  id="edit-nama"
                  type="text"
                  value={editData.nama_lengkap}
                  onChange={(e) => setEditData({ ...editData, nama_lengkap: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="input-label" htmlFor="edit-email">Email</label>
                <input
                  id="edit-email"
                  type="email"
                  value={editData.email}
                  onChange={(e) => setEditData({ ...editData, email: e.target.value })}
                  className="input-field"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="rounded accent-primary-600"
                  checked={Boolean(editData.terima_email_perubahan)}
                  onChange={(e) => setEditData({ ...editData, terima_email_perubahan: e.target.checked })}
                />
                Terima email perubahan
              </label>
              <div className="flex gap-2">
                <button onClick={handleSaveProfile} disabled={editLoading} className="btn-primary inline-flex items-center gap-2">
                  {editLoading ? (
                    <>
                      <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Menyimpan...
                    </>
                  ) : 'Simpan'}
                </button>
                <button onClick={() => {
                  setEditMode(false);
                  setEditData({
                    username: user?.username || '',
                    nama_lengkap: user?.nama_lengkap || '',
                    email: user?.email || '',
                    terima_email_perubahan: Boolean(user?.terima_email_perubahan),
                  });
                }} className="btn-secondary">
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <div className="text-sm text-slate-700 space-y-2">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-primary-100 rounded-full flex items-center justify-center">
                  <span className="text-primary-700 font-bold text-xl">{user?.nama_lengkap?.charAt(0) || 'A'}</span>
                </div>
                <div>
                  <p className="font-semibold text-slate-900">{user?.nama_lengkap || '-'}</p>
                  <p className="text-xs text-slate-500">{user?.jabatan || '-'}</p>
                </div>
              </div>
              <p><span className="font-medium">Username:</span> {user?.username || '-'}</p>
              <p><span className="font-medium">Email:</span> {user?.email || '-'}</p>
              <p><span className="font-medium">Terima email perubahan:</span> {user?.terima_email_perubahan ? 'Aktif' : 'Nonaktif'}</p>
            </div>
          )}

          <hr />

          {/* Ubah PIN */}
          <div>
            <div className="flex items-center justify-between">
              <button
                onClick={() => { setShowChangePin(!showChangePin); setPinError(''); setPinSuccess(''); }}
                className="text-sm text-purple-600 hover:underline font-medium inline-flex items-center gap-1.5"
              >
                {showChangePin ? (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                    Tutup
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                    </svg>
                    Ubah PIN
                  </>
                )}
              </button>
              {hasPin === false && (
                <span className="badge badge-danger">PIN belum diatur</span>
              )}
              {hasPin === true && (
                <span className="badge badge-success">PIN aktif</span>
              )}
            </div>

            {showChangePin && (
              <div className="mt-3 space-y-3">
                {pinSuccess && <div className="p-2 bg-primary-50 border border-primary-200 rounded-lg text-primary-700 text-sm">{pinSuccess}</div>}
                {pinError && <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm">{pinError}</div>}
                {!pinSuccess && (
                  <>
                    <div className="p-3 bg-purple-50 rounded-lg border border-purple-100">
                      <p className="text-xs text-purple-700">
                        PIN digunakan untuk verifikasi setiap transaksi (pembayaran, pengeluaran, infak, dll).
                        {hasPin ? ' Masukkan password untuk mengubah PIN.' : ' Atur PIN Anda sekarang.'}
                      </p>
                    </div>
                    <div>
                      <label className="input-label" htmlFor="pin-password">Password Akun</label>
                      <input
                        id="pin-password"
                        type="password"
                        value={pinSetup.password}
                        onChange={(e) => setPinSetup({ ...pinSetup, password: e.target.value })}
                        placeholder="Masukkan password akun Anda"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="input-label" htmlFor="pin-baru">PIN Baru <span className="text-rose-500">*</span> (6 digit)</label>
                      <input
                        id="pin-baru"
                        type="password"
                        inputMode="numeric"
                        value={pinSetup.newPin}
                        onChange={(e) => setPinSetup({ ...pinSetup, newPin: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                        placeholder="6 digit angka"
                        className="input-field tracking-widest text-center text-lg"
                        maxLength={6}
                      />
                      <p className="help-text">{pinSetup.newPin.length}/6 digit</p>
                    </div>
                    <div>
                      <label className="input-label" htmlFor="pin-konfirmasi">Konfirmasi PIN Baru</label>
                      <input
                        id="pin-konfirmasi"
                        type="password"
                        inputMode="numeric"
                        value={pinSetup.confirmPin}
                        onChange={(e) => setPinSetup({ ...pinSetup, confirmPin: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                        placeholder="Ulangi PIN baru"
                        className="input-field tracking-widest text-center text-lg"
                        maxLength={6}
                      />
                      {pinSetup.newPin && pinSetup.confirmPin && (
                        <p className={`text-xs mt-1 flex items-center gap-1 ${pinSetup.newPin === pinSetup.confirmPin ? 'text-primary-600' : 'text-rose-500'}`}>
                          {pinSetup.newPin === pinSetup.confirmPin ? (
                            <>
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              PIN cocok
                            </>
                          ) : (
                            <>
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                              </svg>
                              PIN tidak cocok
                            </>
                          )}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={handleSetPin}
                      disabled={pinLoading || pinSetup.newPin.length < 6}
                      className="btn-primary w-full inline-flex items-center justify-center gap-2"
                    >
                      {pinLoading ? (
                        <>
                          <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                          </svg>
                          Menyimpan...
                        </>
                      ) : (hasPin ? 'Perbarui PIN' : 'Atur PIN')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <hr />

          {/* Ganti Password */}
          <div>
            <button
              onClick={() => { setShowChangePwd(!showChangePwd); setPwdError(''); setPwdSuccess(''); }}
              className="text-sm text-orange-600 hover:underline font-medium inline-flex items-center gap-1.5"
            >
              {showChangePwd ? (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  Tutup
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                  Ganti Password
                </>
              )}
            </button>

            {showChangePwd && (
              <div className="mt-3 space-y-3">
                {pwdSuccess && <div className="p-2 bg-primary-50 border border-primary-200 rounded-lg text-primary-700 text-sm">{pwdSuccess}</div>}
                {pwdError && <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm">{pwdError}</div>}
                <div>
                  <label className="input-label" htmlFor="pwd-baru">Password Baru</label>
                  <div className="relative">
                    <input
                      id="pwd-baru"
                      type={showPassword ? 'text' : 'password'}
                      value={pwdData.password}
                      onChange={(e) => setPwdData({ ...pwdData, password: e.target.value })}
                      placeholder="Minimal 6 karakter"
                      className="input-field pr-10"
                      minLength={6}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600"
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    >
                      {showPassword ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.363-3.364m6.026-2.043A9.955 9.955 0 0112 5c4.478 0 8.268 2.943 9.542 7a10.025 10.025 0 01-4.132 5.411M15 12a3 3 0 11-6 0 3 3 0 016 0zm-3 0h.01" />
                        </svg>
                      ) : (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="input-label" htmlFor="pwd-konfirmasi">Konfirmasi Password</label>
                  <div className="relative">
                    <input
                      id="pwd-konfirmasi"
                      type={showPassword ? 'text' : 'password'}
                      value={pwdData.konfirmasi}
                      onChange={(e) => setPwdData({ ...pwdData, konfirmasi: e.target.value })}
                      placeholder="Ulangi password baru"
                      className="input-field pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600"
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    >
                      {showPassword ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.363-3.364m6.026-2.043A9.955 9.955 0 0112 5c4.478 0 8.268 2.943 9.542 7a10.025 10.025 0 01-4.132 5.411M15 12a3 3 0 11-6 0 3 3 0 016 0zm-3 0h.01" />
                        </svg>
                      ) : (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="input-label" htmlFor="pwd-pin">PIN Verifikasi</label>
                  <input
                    id="pwd-pin"
                    type="password"
                    value={pwdPin}
                    onChange={(e) => setPwdPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Masukkan PIN Anda (6 digit)"
                    className="input-field"
                    maxLength={6}
                    inputMode="numeric"
                    pattern="[0-9]*"
                  />
                </div>
                <button onClick={handleChangePassword} disabled={pwdLoading} className="btn-primary w-full inline-flex items-center justify-center gap-2">
                  {pwdLoading ? (
                    <>
                      <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Menyimpan...
                    </>
                  ) : 'Simpan Password Baru'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* === QR LOGIN APP === */}
        <div className="card space-y-4 animate-fade-in">
          <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3">QR Login Aplikasi Android</h3>
          <p className="text-sm text-slate-600">
            Buat QR code untuk login ke aplikasi Android. Scan dengan kamera aplikasi.
          </p>

          <div>
            <label className="input-label" htmlFor="qr-password">Password untuk Generate QR</label>
            <input
              id="qr-password"
              type="password"
              className="input-field"
              placeholder="Masukkan password"
              value={qrPassword}
              onChange={(e) => setQrPassword(e.target.value)}
            />
          </div>
          <button
            onClick={handleGenerateQr}
            disabled={qrLoading || !qrPassword}
            className="btn-primary w-full inline-flex items-center justify-center gap-2"
          >
            {qrLoading ? (
              <>
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Membuat QR...
              </>
            ) : 'Buat QR Login'}
          </button>

          {qrDataUrl && (
            <div className="text-center">
              <img src={qrDataUrl} alt="QR Login App" className="mx-auto rounded border" />
              <p className="text-xs text-slate-500 mt-2">Scan di aplikasi Android untuk login otomatis</p>
            </div>
          )}
        </div>

        {/* === LOGIN DEEP LINK === */}
        <div className="card space-y-4 lg:col-span-2 animate-fade-in">
          <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3">Login Langsung via Deep Link</h3>
          <p className="text-sm text-slate-600">Buka tautan untuk login ke aplikasi Android di perangkat ini (ada jeda proses 3 detik).</p>

          <div className="flex gap-3">
            <input
              type="password"
              className="input-field flex-1"
              placeholder="Masukkan password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
            />
            <button onClick={handleLoginApp} disabled={loading || !loginPassword} className="btn-secondary whitespace-nowrap inline-flex items-center gap-2">
              {loading ? (
                <>
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Memverifikasi...
                </>
              ) : 'Buka Aplikasi'}
            </button>
          </div>

          {deepLink && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs break-all">
              <p className="font-semibold text-slate-700 mb-1">Deep Link:</p>
              <a href={deepLink} className="text-sky-600 hover:underline">{deepLink}</a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
