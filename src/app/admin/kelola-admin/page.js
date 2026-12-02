'use client';

import { useState, useEffect } from 'react';
// Daftar modul & label dari policy RBAC terpusat (@/lib/policy)
import { MODULES, MODULE_LABELS } from '@/lib/policy';
import { SkeletonTable } from '@/components/SkeletonLoader';

function ExportDatabaseSection() {
  const [exportPassword, setExportPassword] = useState('');
  const [exportLoading, setExportLoading] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportSuccess, setExportSuccess] = useState('');

  const handleExportPlain = async () => {
    setExportError(''); setExportSuccess('');
    setExportLoading(true);
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch('/api/export/database', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!data.success) { setExportError(data.pesan); return; }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-tpq-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setExportSuccess('Database berhasil diekspor sebagai JSON');
    } catch { setExportError('Gagal mengekspor database'); }
    finally { setExportLoading(false); }
  };

  const handleExportEncrypted = async () => {
    if (!exportPassword || exportPassword.length < 4) {
      setExportError('Password enkripsi minimal 4 karakter'); return;
    }
    setExportError(''); setExportSuccess('');
    setExportLoading(true);
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch('/api/export/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: exportPassword }),
      });
      if (!res.ok) {
        const data = await res.json();
        setExportError(data.pesan || 'Gagal mengekspor');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-tpq-${new Date().toISOString().split('T')[0]}.tpqdb`;
      a.click();
      URL.revokeObjectURL(url);
      setExportSuccess('Database terenkripsi berhasil diekspor (.tpqdb)');
      setExportPassword('');
    } catch { setExportError('Gagal mengekspor database terenkripsi'); }
    finally { setExportLoading(false); }
  };

  return (
    <div className="space-y-3 animate-fade-in">
      {exportError && <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm">{exportError}</div>}
      {exportSuccess && <div className="p-2 bg-primary-50 border border-primary-200 rounded-lg text-primary-700 text-sm">{exportSuccess}</div>}
      <div className="flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-48">
          <label className="input-label" htmlFor="export-password">
            Password Enkripsi <span className="text-slate-400 font-normal">(opsional untuk enkripsi AES-256)</span>
          </label>
          <input
            id="export-password"
            type="password"
            value={exportPassword}
            onChange={(e) => setExportPassword(e.target.value)}
            placeholder="Password untuk enkripsi file"
            className="input-field"
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExportPlain}
            disabled={exportLoading}
            className="btn-secondary text-sm inline-flex items-center gap-1.5"
          >
            {exportLoading ? (
              <>
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Mengunduh...
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                JSON Biasa
              </>
            )}
          </button>
          <button
            onClick={handleExportEncrypted}
            disabled={exportLoading || !exportPassword}
            className="btn-primary text-sm inline-flex items-center gap-1.5"
          >
            {exportLoading ? (
              <>
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Mengunduh...
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                Terenkripsi (.tpqdb)
              </>
            )}
          </button>
        </div>
      </div>
      <p className="help-text">File .tpqdb dienkripsi dengan AES-256. Simpan password dengan aman untuk keperluan restore.</p>
    </div>
  );
}

export default function ManageAdminPage() {
  const [loading, setLoading] = useState(false);
  const [adminList, setAdminList] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    nama_lengkap: '',
    jabatan: 'Pengajar',
    email: '',
    username: '',
    password: '',
    pin: '',
  });
  const [pinForm, setPinForm] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState({ show: false, id: null, pin: '' });
  const [editAccess, setEditAccess] = useState({ show: false, admin: null, akses: {} });
  const [resetPassword, setResetPassword] = useState({ show: false, admin: null, password: '', konfirmasi: '', pin: '' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const jabatanList = ['Pengajar', 'Sekretaris', 'Bendahara', 'Pimpinan TPQ', 'Lainnya'];
  // Developer role is not assignable via UI — it's a system-level super-admin
  
  // Daftar modul akses dibangun dinamis dari policy agar modul baru
  // (alumni, notifikasi_email, kelola_admin, cleanup_jurnal, absensi, dll) otomatis ikut.
  const menuAkses = MODULES.map((key) => ({ key, label: MODULE_LABELS?.[key] || key }));

  useEffect(() => {
    fetchCurrentUser();
    fetchAdmins();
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

  const fetchAdmins = async () => {
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    
    try {
      const res = await fetch('/api/admin', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setAdminList(data.data);
      }
    } catch (err) {
      setError('Gagal memuat data admin');
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    setError('');

    if (!formData.nama_lengkap || !formData.email || !formData.username || !formData.password) {
      setError('Semua field wajib diisi');
      return;
    }
    if (formData.username.length < 3) {
      setError('Username minimal 3 karakter');
      return;
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(formData.username)) {
      setError('Username hanya boleh huruf, angka, titik, strip, atau underscore');
      return;
    }
    if (!/^\d{6}$/.test(formData.pin)) {
      setError('PIN admin baru wajib 6 digit angka');
      return;
    }

    setShowPinModal(true);
    setPinForm('');
  };

  const handleSubmit = async () => {
    if (!pinForm) {
      setError('PIN wajib diisi');
      return;
    }

    setError('');
    setSuccess('');
    setLoading(true);
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...formData,
          verify_pin: pinForm,
        })
      });

      const data = await res.json();

      if (data.success) {
        setSuccess(data.pesan || 'Admin baru berhasil ditambahkan!');
        setShowForm(false);
        setShowPinModal(false);
        setPinForm('');
        setFormData({ nama_lengkap: '', jabatan: 'Pengajar', email: '', username: '', password: '', pin: '' });
        fetchAdmins();
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menambahkan admin');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirm.pin) {
      setError('PIN wajib diisi');
      return;
    }

    setError('');
    setSuccess('');
    setLoading(true);
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch(`/api/admin/${deleteConfirm.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ pin: deleteConfirm.pin })
      });

      const data = await res.json();

      if (data.success) {
        setSuccess('Admin berhasil dihapus!');
        setDeleteConfirm({ show: false, id: null, pin: '' });
        fetchAdmins();
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menghapus admin');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAccess = async () => {
    setError('');
    setLoading(true);
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch(`/api/admin/${editAccess.admin.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          akses: editAccess.akses,
          verify_pin: editAccess.pin || '',
        })
      });

      const data = await res.json();

      if (data.success) {
        setSuccess(`Akses ${editAccess.admin.nama_lengkap} berhasil diperbarui!`);
        setEditAccess({ show: false, admin: null, akses: {} });
        fetchAdmins();
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal memperbarui akses');
    } finally {
      setLoading(false);
    }
  };

  const openAccessEditor = (admin) => {
    const currentAkses = admin.akses || {};
    setEditAccess({ show: true, admin, akses: currentAkses, pin: '' });
  };

  const handleResetPassword = async () => {
    if (!resetPassword.password || resetPassword.password.length < 6) {
      setError('Password minimal 6 karakter'); return;
    }
    if (resetPassword.password !== resetPassword.konfirmasi) {
      setError('Konfirmasi password tidak cocok'); return;
    }
    if (!resetPassword.pin) {
      setError('PIN wajib diisi'); return;
    }
    setError(''); setSuccess('');
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch(`/api/admin/${resetPassword.admin.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: resetPassword.password, verify_pin: resetPassword.pin }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(`Password ${resetPassword.admin.nama_lengkap} berhasil direset!`);
        setResetPassword({ show: false, admin: null, password: '', konfirmasi: '', pin: '' });
      } else {
        setError(data.pesan || 'Gagal mereset password');
      }
    } catch { setError('Terjadi kesalahan'); }
    finally { setLoading(false); }
  };

  // Only Developer / Pimpinan TPQ can manage admins
  if (currentUser && currentUser.jabatan !== 'Pimpinan TPQ' && currentUser.jabatan !== 'Developer') {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-slate-900">Akses Terbatas</h2>
        <p className="text-slate-500 mt-2">Hanya Pimpinan TPQ atau Developer yang dapat mengelola data admin</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Kelola Admin</h1>
          <p className="page-subtitle">Manajemen akun administrator sistem</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setShowForm(!showForm); if (showForm) setFormData({ nama_lengkap: '', jabatan: 'Pengajar', email: '', username: '', password: '', pin: '' }); }}
            className={`${showForm ? 'btn-secondary' : 'btn-primary'} inline-flex items-center gap-2`}
          >
            {showForm ? (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                Batal
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                Tambah Admin
              </>
            )}
          </button>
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

      {/* Form Tambah Admin */}
      {showForm && (
        <div className="card border-l-4 border-l-primary-500 animate-fade-in">
          <div className="border-b border-slate-100 pb-3 mb-4">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
              </svg>
              Tambah Admin Baru
            </h3>
            <p className="text-xs text-slate-500 mt-1">Tentukan PIN 6 digit untuk admin baru — dipakai untuk verifikasi setiap transaksi.</p>
          </div>
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="input-label" htmlFor="admin-nama">
                  Nama Lengkap <span className="text-rose-500">*</span>
                </label>
                <input
                  id="admin-nama"
                  type="text"
                  value={formData.nama_lengkap}
                  onChange={(e) => setFormData({ ...formData, nama_lengkap: e.target.value })}
                  placeholder="Nama lengkap admin"
                  className="input-field"
                  required
                />
              </div>

              <div>
                <label className="input-label" htmlFor="admin-jabatan">
                  Jabatan <span className="text-rose-500">*</span>
                </label>
                <select
                  id="admin-jabatan"
                  value={formData.jabatan}
                  onChange={(e) => setFormData({ ...formData, jabatan: e.target.value })}
                  className="input-field"
                  required
                >
                  {jabatanList.map(jab => (
                    <option key={jab} value={jab}>{jab}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="input-label" htmlFor="admin-username">
                  Username <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">@</span>
                  <input
                    id="admin-username"
                    type="text"
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') })}
                    placeholder="username.admin"
                    className="input-field pl-7"
                    minLength={3}
                    maxLength={50}
                    required
                  />
                </div>
                <p className="help-text">Min. 3 karakter · huruf kecil, angka, titik, strip, atau underscore</p>
              </div>

              <div>
                <label className="input-label" htmlFor="admin-email">
                  Email <span className="text-rose-500">*</span>
                </label>
                <input
                  id="admin-email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="email@example.com"
                  className="input-field"
                  required
                />
              </div>

              <div>
                <label className="input-label" htmlFor="admin-password">
                  Password <span className="text-rose-500">*</span>
                </label>
                <input
                  id="admin-password"
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Minimal 6 karakter"
                  className="input-field"
                  minLength="6"
                  required
                />
                <p className="help-text">Digunakan untuk login ke dashboard</p>
              </div>

              <div>
                <label className="input-label" htmlFor="admin-pin">
                  PIN Admin Baru <span className="text-rose-500">*</span>
                </label>
                <input
                  id="admin-pin"
                  type="password"
                  value={formData.pin}
                  onChange={(e) => setFormData({ ...formData, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                  placeholder="6 digit angka"
                  className="input-field tracking-widest text-center text-lg"
                  maxLength={6}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  required
                />
                <p className="help-text">PIN 6 digit untuk verifikasi transaksi admin baru</p>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={loading}
                className="btn-primary"
              >
                Simpan Admin
              </button>
              <button
                type="button"
                onClick={() => { setShowForm(false); setFormData({ nama_lengkap: '', jabatan: 'Pengajar', email: '', username: '', password: '', pin: '' }); }}
                className="btn-secondary"
              >
                Batal
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Daftar Admin */}
      <div className="card animate-fade-in">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <h3 className="text-sm font-semibold text-slate-900">Daftar Administrator</h3>
          <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">{adminList.length} admin</span>
        </div>

        {loading && !showForm ? (
          <SkeletonTable rows={5} cols={5} />
        ) : adminList.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
            <p className="text-sm font-medium text-slate-600">Belum ada administrator</p>
            <p className="text-xs text-slate-400 mt-1">Tambahkan admin baru untuk mengelola sistem</p>
          </div>
        ) : (
          <div className="table-container">
            <table className="w-full text-sm">
              <thead>
                <tr className="table-header">
                  <th className="table-cell text-left">Admin</th>
                  <th className="table-cell text-left hidden md:table-cell">Username</th>
                  <th className="table-cell text-left hidden lg:table-cell">Email</th>
                  <th className="table-cell text-center">Status</th>
                  <th className="table-cell text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {adminList.map((admin) => (
                  <tr key={admin.id} className="table-row">
                    <td className="table-cell">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-primary-100 flex items-center justify-center flex-shrink-0">
                          <span className="text-primary-700 font-bold text-sm">{admin.nama_lengkap?.charAt(0) || 'A'}</span>
                        </div>
                        <div>
                          <div className="font-medium text-slate-900 flex items-center gap-1.5">
                            {admin.nama_lengkap}
                            {admin.id === currentUser?.id && (
                              <span className="badge badge-info">Anda</span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">{admin.jabatan}</div>
                          <div className="text-xs text-slate-400 md:hidden font-mono mt-0.5">{admin.username || '-'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="table-cell hidden md:table-cell">
                      <span className="font-mono text-xs bg-slate-100 text-slate-700 px-2 py-1 rounded">
                        {admin.username || <span className="text-slate-400 italic">-</span>}
                      </span>
                    </td>
                    <td className="table-cell hidden lg:table-cell text-slate-500 text-xs">{admin.email}</td>
                    <td className="table-cell text-center">
                      <span className={`badge ${admin.is_active ? 'badge-success' : 'badge-danger'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${admin.is_active ? 'bg-primary-500' : 'bg-rose-500'}`}></span>
                        {admin.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="table-cell whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        {admin.id !== currentUser?.id && (
                          <>
                            {/* Developer can manage Pimpinan TPQ accounts; Pimpinan TPQ only manages non-Pimpinan */}
                            {(admin.jabatan !== 'Pimpinan TPQ' && admin.jabatan !== 'Developer') || currentUser?.jabatan === 'Developer' ? (
                              <button
                                onClick={() => openAccessEditor(admin)}
                                className="p-1.5 text-sky-500 hover:text-sky-700 hover:bg-sky-50 rounded transition-colors"
                                title="Kelola Akses"
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                                </svg>
                              </button>
                            ) : null}
                            <button
                              onClick={() => setResetPassword({ show: true, admin, password: '', konfirmasi: '', pin: '' })}
                              className="p-1.5 text-orange-500 hover:text-orange-700 hover:bg-orange-50 rounded transition-colors"
                              title="Reset Password"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                              </svg>
                            </button>
                            <button
                              onClick={() => setDeleteConfirm({ show: true, id: admin.id, pin: '' })}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors"
                              title="Hapus admin"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Export Database Section */}
      <div className="card animate-fade-in">
        <div className="border-b border-slate-100 pb-3 mb-4">
          <h3 className="text-sm font-semibold text-slate-900">Export Database</h3>
          <p className="text-sm text-slate-600 mt-1">
            Unduh backup seluruh data database. Untuk keamanan, enkripsi file dengan password.
          </p>
        </div>
        <ExportDatabaseSection />
      </div>

      {/* PIN Modal for Add Admin */}
      {showPinModal && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 className="text-lg font-semibold text-slate-900 mb-4">Verifikasi PIN</h3>
            <p className="text-slate-600 mb-4">Masukkan PIN Anda untuk menambahkan admin baru.</p>
            <label className="input-label" htmlFor="pin-tambah-admin">PIN Anda untuk konfirmasi</label>
            <input
              id="pin-tambah-admin"
              type="password"
              value={pinForm}
              onChange={(e) => setPinForm(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Masukkan PIN Anda (6 digit)"
              className="input-field mb-4"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={() => { setShowPinModal(false); setPinForm(''); }}
                className="btn-secondary flex-1"
              >
                Batal
              </button>
              <button
                onClick={handleSubmit}
                disabled={loading || !pinForm}
                className="btn-primary flex-1 inline-flex items-center justify-center gap-2"
              >
                {loading ? (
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

      {/* Delete Confirmation Modal */}
      {deleteConfirm.show && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 className="text-lg font-semibold text-slate-900 mb-4">Konfirmasi Hapus Admin</h3>
            <p className="text-slate-600 mb-4">
              Masukkan PIN Anda untuk menghapus admin ini.
            </p>
            <label className="input-label" htmlFor="pin-hapus-admin">PIN Anda untuk konfirmasi</label>
            <input
              id="pin-hapus-admin"
              type="password"
              value={deleteConfirm.pin}
              onChange={(e) => setDeleteConfirm({ ...deleteConfirm, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })}
              placeholder="Masukkan PIN Anda (6 digit)"
              className="input-field mb-4"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={handleDelete}
                disabled={loading || !deleteConfirm.pin}
                className="btn-danger flex-1 inline-flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Menghapus...
                  </>
                ) : 'Hapus'}
              </button>
              <button
                onClick={() => setDeleteConfirm({ show: false, id: null, pin: '' })}
                className="btn-secondary flex-1"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Access Control Modal */}
      {editAccess.show && (
        <div className="modal-backdrop">
          <div className="modal-panel max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-slate-900 mb-2">
              Kelola Akses: {editAccess.admin?.nama_lengkap}
            </h3>
            <p className="text-sm text-slate-600 mb-1">
              Jabatan: {editAccess.admin?.jabatan}
            </p>
            <p className="help-text mb-4">Centang modul yang boleh diakses oleh admin ini.</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
              {menuAkses.map(menu => (
                <label key={menu.key} className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-100 hover:border-primary-200 hover:bg-primary-50/50 cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={editAccess.akses[menu.key] !== false}
                    onChange={(e) => {
                      setEditAccess(prev => ({
                        ...prev,
                        akses: { ...prev.akses, [menu.key]: e.target.checked }
                      }));
                    }}
                    className="w-4 h-4 accent-primary-600 border-slate-300 rounded flex-shrink-0"
                  />
                  <span className="text-sm text-slate-700">{menu.label}</span>
                </label>
              ))}
            </div>

            <div className="mb-4">
              <label className="input-label" htmlFor="pin-kelola-akses">PIN Anda untuk konfirmasi</label>
              <input
                id="pin-kelola-akses"
                type="password"
                value={editAccess.pin || ''}
                onChange={(e) => setEditAccess(prev => ({ ...prev, pin: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                placeholder="Masukkan PIN Anda (6 digit)"
                className="input-field"
                maxLength={6}
                inputMode="numeric"
                pattern="[0-9]*"
              />
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setEditAccess({ show: false, admin: null, akses: {} })}
                className="btn-secondary flex-1"
              >
                Batal
              </button>
              <button
                onClick={handleSaveAccess}
                disabled={loading || !editAccess.pin}
                className="btn-primary flex-1 inline-flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Menyimpan...
                  </>
                ) : 'Simpan Akses'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Reset Password Modal */}
      {resetPassword.show && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 className="text-lg font-semibold text-slate-900 mb-2">Reset Password Admin</h3>
            <p className="text-sm text-slate-600 mb-4">
              Reset password untuk: <strong>{resetPassword.admin?.nama_lengkap}</strong> ({resetPassword.admin?.jabatan})
            </p>
            <div className="space-y-3">
              <div>
                <label className="input-label" htmlFor="reset-password">Password Baru</label>
                <input
                  id="reset-password"
                  type="password"
                  value={resetPassword.password}
                  onChange={(e) => setResetPassword(prev => ({ ...prev, password: e.target.value }))}
                  placeholder="Minimal 6 karakter"
                  className="input-field"
                  minLength={6}
                />
              </div>
              <div>
                <label className="input-label" htmlFor="reset-konfirmasi">Konfirmasi Password</label>
                <input
                  id="reset-konfirmasi"
                  type="password"
                  value={resetPassword.konfirmasi}
                  onChange={(e) => setResetPassword(prev => ({ ...prev, konfirmasi: e.target.value }))}
                  placeholder="Ulangi password baru"
                  className="input-field"
                />
              </div>
              <div>
                <label className="input-label" htmlFor="reset-pin">PIN Anda untuk konfirmasi</label>
                <input
                  id="reset-pin"
                  type="password"
                  value={resetPassword.pin}
                  onChange={(e) => setResetPassword(prev => ({ ...prev, pin: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                  placeholder="Masukkan PIN Anda (6 digit)"
                  className="input-field"
                  maxLength={6}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoFocus
                />
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setResetPassword({ show: false, admin: null, password: '', konfirmasi: '', pin: '' })}
                className="btn-secondary flex-1"
              >
                Batal
              </button>
              <button
                onClick={handleResetPassword}
                disabled={loading || !resetPassword.pin}
                className="btn-primary flex-1 inline-flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Menyimpan...
                  </>
                ) : 'Reset Password'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
