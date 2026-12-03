'use client';

import { useState, useEffect, useCallback } from 'react';
import { SkeletonList } from '@/components/SkeletonLoader';
import { can } from '@/lib/policy';

const EMPTY_SERVER = {
  nama: '',
  tipe: 'primary',
  smtp_host: '',
  smtp_port: 587,
  smtp_user: '',
  smtp_pass: '',
  smtp_from: '',
  smtp_secure: false,
};

export default function NotifikasiEmailPage() {
  const [currentUser, setCurrentUser] = useState(null);
  const [servers, setServers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [logStats, setLogStats] = useState({ total: 0, sukses: 0, gagal: 0 });
  const [logPage, setLogPage] = useState(1);
  const [logTotalPages, setLogTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ ...EMPTY_SERVER });
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);

  // Test email
  const [testEmailLoading, setTestEmailLoading] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState(null);

  // Delete
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletePin, setDeletePin] = useState('');

  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : '';
  const headers = { Authorization: `Bearer ${token}` };
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };

  // Guard akses mengikuti policy terpusat (selaras dengan visibilitas menu sidebar)
  const bolehLihatNotifikasiEmail = currentUser
    ? can(currentUser.akses, 'notifikasi_email', 'view', currentUser.jabatan)
    : false;

  useEffect(() => {
    fetchCurrentUser();
  }, []);

  useEffect(() => {
    if (bolehLihatNotifikasiEmail) {
      fetchServers();
      fetchLogs(1);
    }
  }, [bolehLihatNotifikasiEmail]);

  const fetchCurrentUser = async () => {
    try {
      const res = await fetch('/api/auth/me', { headers });
      const data = await res.json();
      if (data.success) setCurrentUser(data.user);
    } catch { /* ignore */ }
    setLoading(false);
  };

  const fetchServers = async () => {
    try {
      const res = await fetch('/api/email-server', { headers });
      const data = await res.json();
      if (data.success) setServers(data.data || []);
    } catch { /* ignore */ }
  };

  const fetchLogs = async (page = 1) => {
    try {
      const res = await fetch(`/api/email-log?page=${page}&limit=20`, { headers });
      const data = await res.json();
      if (data.success) {
        setLogs(data.data || []);
        setLogStats(data.stats || { total: 0, sukses: 0, gagal: 0 });
        setLogPage(data.pagination?.page || 1);
        setLogTotalPages(data.pagination?.totalPages || 1);
      }
    } catch { /* ignore */ }
  };

  // ── Form handlers ──────────────────────────────────────
  const openAddForm = (tipe = 'primary') => {
    setEditingId(null);
    setForm({ ...EMPTY_SERVER, tipe });
    setPin('');
    setShowForm(true);
    setError('');
  };

  const openEditForm = (server) => {
    setEditingId(server.id);
    setForm({
      nama: server.nama,
      tipe: server.tipe,
      smtp_host: server.smtp_host,
      smtp_port: server.smtp_port,
      smtp_user: server.smtp_user,
      smtp_pass: '', // Tidak tampilkan password lama
      smtp_from: server.smtp_from || '',
      smtp_secure: server.smtp_secure,
    });
    setPin('');
    setShowForm(true);
    setError('');
  };

  const handleSave = async () => {
    if (!pin) { setError('PIN wajib diisi'); return; }
    if (!form.nama || !form.smtp_host || !form.smtp_user) {
      setError('Nama, SMTP Host, dan Email wajib diisi'); return;
    }
    if (!editingId && !form.smtp_pass) {
      setError('Password SMTP wajib diisi untuk server baru'); return;
    }

    setSaving(true);
    setError('');
    try {
      const url = editingId ? `/api/email-server/${editingId}` : '/api/email-server';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: jsonHeaders,
        body: JSON.stringify({ ...form, pin }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(data.pesan);
        setShowForm(false);
        setPin('');
        fetchServers();
      } else {
        setError(data.pesan);
      }
    } catch {
      setError('Gagal menyimpan');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletePin || !deleteTarget) return;
    try {
      const res = await fetch(`/api/email-server/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: jsonHeaders,
        body: JSON.stringify({ pin: deletePin }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(data.pesan);
        setDeleteTarget(null);
        setDeletePin('');
        fetchServers();
      } else {
        setError(data.pesan);
      }
    } catch {
      setError('Gagal menghapus');
    }
  };

  const handleTestEmail = async () => {
    setTestEmailLoading(true);
    setTestEmailResult(null);
    try {
      const res = await fetch('/api/pengaturan/test-email', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ email: currentUser?.email }),
      });
      const data = await res.json();
      setTestEmailResult({
        success: data.success,
        message: data.pesan || data.message || (data.success ? 'Berhasil' : 'Gagal'),
      });
      if (data.success) fetchLogs(1);
    } catch {
      setTestEmailResult({ success: false, message: 'Gagal terhubung' });
    } finally {
      setTestEmailLoading(false);
    }
  };

  const handleExportLogs = () => {
    window.open(`/api/email-log?export=json`, '_blank');
  };

  // ── Access check ───────────────────────────────────────
  if (loading) {
    return <SkeletonList count={4} />;
  }

  if (!bolehLihatNotifikasiEmail) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-slate-700">Akses Terbatas</h2>
        <p className="text-slate-500 mt-2">Anda tidak memiliki izin untuk membuka halaman Notifikasi Email</p>
      </div>
    );
  }

  const primaryServers = servers.filter(s => s.tipe === 'primary');
  const backupServers  = servers.filter(s => s.tipe === 'backup');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Notifikasi Email</h1>
          <p className="page-subtitle">Kelola server SMTP utama & cadangan untuk pengiriman pemberitahuan CRUD</p>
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

      {/* ═══ Server Utama ═══ */}
      <div className="card animate-fade-in">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-primary-500"></span>
            Server Utama (Primary)
          </h3>
          <button onClick={() => openAddForm('primary')} className="btn-primary text-sm inline-flex items-center gap-1.5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Tambah Server Utama
          </button>
        </div>
        {primaryServers.length === 0 ? (
          <div className="empty-state rounded-lg border border-dashed border-slate-200">
            <div className="empty-state-icon">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
            </div>
            <p className="text-sm font-medium text-slate-600">Belum ada server utama</p>
            <p className="text-xs text-slate-400 mt-1">Tambahkan server SMTP utama untuk mulai mengirim email</p>
          </div>
        ) : (
          <div className="space-y-3">
            {primaryServers.map(srv => (
              <ServerCard key={srv.id} server={srv} onEdit={openEditForm} onDelete={setDeleteTarget} />
            ))}
          </div>
        )}
      </div>

      {/* ═══ Server Cadangan ═══ */}
      <div className="card animate-fade-in">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-amber-500"></span>
            Server Cadangan (Backup)
          </h3>
          <button onClick={() => openAddForm('backup')} className="btn-secondary text-sm inline-flex items-center gap-1.5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Tambah Server Cadangan
          </button>
        </div>
        <p className="help-text mb-3">
          Jika server utama gagal mengirim, sistem otomatis mencoba server cadangan secara berurutan.
        </p>
        {backupServers.length === 0 ? (
          <div className="empty-state rounded-lg border border-dashed border-slate-200">
            <div className="empty-state-icon">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </div>
            <p className="text-sm font-medium text-slate-600">Belum ada server cadangan</p>
            <p className="text-xs text-slate-400 mt-1">Server cadangan bersifat opsional</p>
          </div>
        ) : (
          <div className="space-y-3">
            {backupServers.map(srv => (
              <ServerCard key={srv.id} server={srv} onEdit={openEditForm} onDelete={setDeleteTarget} />
            ))}
          </div>
        )}
      </div>

      {/* ═══ Test Email ═══ */}
      <div className="card animate-fade-in">
        <h3 className="font-semibold text-slate-900 mb-3 flex items-center gap-2">
          <svg className="w-5 h-5 text-sky-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
          </svg>
          Test Pengiriman Email
        </h3>
        {testEmailResult && (
          <div className={`p-3 rounded-lg border mb-3 text-sm flex items-start gap-2 ${testEmailResult.success ? 'bg-primary-50 border-primary-200 text-primary-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
            {testEmailResult.success ? (
              <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ) : (
              <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            )}
            <span>{testEmailResult.message}</span>
          </div>
        )}
        <button
          onClick={handleTestEmail}
          disabled={testEmailLoading || servers.length === 0}
          className="btn-secondary inline-flex items-center gap-2 text-sm"
        >
          {testEmailLoading ? (
            <>
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Mengirim...
            </>
          ) : `Kirim Email Test ke ${currentUser?.email || 'email Anda'}`}
        </button>
      </div>

      {/* ═══ Log Pengiriman Email ═══ */}
      <div className="card animate-fade-in">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2">
            <svg className="w-5 h-5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Log Pengiriman Email
          </h3>
          <button onClick={handleExportLogs} className="btn-secondary text-sm inline-flex items-center gap-1.5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Export JSON
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3 mb-4">
          <div className="p-3 bg-slate-50 rounded-lg text-center">
            <p className="stat-value">{logStats.total}</p>
            <p className="stat-label">Total</p>
          </div>
          <div className="p-3 bg-primary-50 rounded-lg text-center">
            <p className="stat-value text-primary-700">{logStats.sukses}</p>
            <p className="stat-label text-primary-600">Sukses</p>
          </div>
          <div className="p-3 bg-rose-50 rounded-lg text-center">
            <p className="stat-value text-rose-700">{logStats.gagal}</p>
            <p className="stat-label text-rose-600">Gagal</p>
          </div>
        </div>

        {/* Log list */}
        {logs.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <p className="text-sm font-medium text-slate-600">Belum ada log pengiriman email</p>
            <p className="text-xs text-slate-400 mt-1">Log akan muncul setelah ada email terkirim</p>
          </div>
        ) : (
          <div className="space-y-2 max-h-96 overflow-y-auto animate-fade-in">
            {logs.map(log => (
              <div key={log.id} className="flex items-start gap-3 p-3 bg-slate-50 rounded-lg text-sm">
                <span className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${log.status === 'success' ? 'bg-primary-500' : 'bg-rose-500'}`}></span>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-slate-800 truncate">{log.subjek}</p>
                  <p className="text-slate-500 text-xs flex items-center gap-1">
                    <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                    <span className="truncate">{log.kepada}</span>
                  </p>
                  {log.server_nama && <p className="text-slate-400 text-xs">via {log.server_nama}</p>}
                  {log.error_message && <p className="text-rose-500 text-xs mt-1">{log.error_message}</p>}
                </div>
                <span className="text-xs text-slate-400 whitespace-nowrap">
                  {new Date(log.created_at).toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {logTotalPages > 1 && (
          <div className="flex items-center justify-center gap-3 mt-4">
            <button
              disabled={logPage <= 1}
              onClick={() => fetchLogs(logPage - 1)}
              className="btn-secondary text-sm"
              aria-label="Halaman sebelumnya"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <span className="px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-sm font-semibold">
              Hal {logPage} / {logTotalPages}
            </span>
            <button
              disabled={logPage >= logTotalPages}
              onClick={() => fetchLogs(logPage + 1)}
              className="btn-secondary text-sm"
              aria-label="Halaman berikutnya"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {/* ═══ Add/Edit Server Modal ═══ */}
      {showForm && (
        <div className="modal-backdrop">
          <div className="modal-panel max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-slate-900 mb-4">
              {editingId ? 'Edit Server Email' : 'Tambah Server Email'}
            </h3>

            <div className="space-y-3">
              <div>
                <label className="input-label" htmlFor="smtp-nama">Nama Server</label>
                <input id="smtp-nama" type="text" value={form.nama} onChange={e => setForm(f => ({ ...f, nama: e.target.value }))} placeholder="misal: Gmail Utama" className="input-field" />
              </div>

              <div>
                <label className="input-label" htmlFor="smtp-tipe">Tipe</label>
                <select id="smtp-tipe" value={form.tipe} onChange={e => setForm(f => ({ ...f, tipe: e.target.value }))} className="input-field">
                  <option value="primary">Primary (Utama)</option>
                  <option value="backup">Backup (Cadangan)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="input-label" htmlFor="smtp-host">SMTP Host</label>
                  <input id="smtp-host" type="text" value={form.smtp_host} onChange={e => setForm(f => ({ ...f, smtp_host: e.target.value }))} placeholder="smtp.gmail.com" className="input-field" />
                </div>
                <div>
                  <label className="input-label" htmlFor="smtp-port">SMTP Port</label>
                  <input id="smtp-port" type="number" value={form.smtp_port} onChange={e => setForm(f => ({ ...f, smtp_port: parseInt(e.target.value) || 587 }))} placeholder="587" className="input-field" />
                </div>
              </div>

              <div>
                <label className="input-label" htmlFor="smtp-user">Alamat Email (SMTP User)</label>
                <input id="smtp-user" type="email" value={form.smtp_user} onChange={e => setForm(f => ({ ...f, smtp_user: e.target.value }))} placeholder="noreply@example.com" className="input-field" />
              </div>

              <div>
                <label className="input-label" htmlFor="smtp-pass">
                  Password / App Password
                  {editingId && <span className="text-xs text-slate-400 font-normal ml-1">(kosongkan jika tidak ingin mengubah)</span>}
                </label>
                <input id="smtp-pass" type="password" value={form.smtp_pass} onChange={e => setForm(f => ({ ...f, smtp_pass: e.target.value }))} placeholder={editingId ? '••••••••' : 'Masukkan password'} className="input-field" />
              </div>

              <div>
                <label className="input-label" htmlFor="smtp-from">
                  From Address <span className="text-xs text-slate-400 font-normal">(opsional, default = email di atas)</span>
                </label>
                <input id="smtp-from" type="email" value={form.smtp_from} onChange={e => setForm(f => ({ ...f, smtp_from: e.target.value }))} placeholder="noreply@tpq.com" className="input-field" />
              </div>

              <div className="flex items-center gap-2">
                <input type="checkbox" id="smtp_secure" checked={form.smtp_secure} onChange={e => setForm(f => ({ ...f, smtp_secure: e.target.checked }))} className="rounded accent-primary-600" />
                <label htmlFor="smtp_secure" className="text-sm text-slate-700">
                  SSL/TLS (port 465). Jika tidak dicentang, menggunakan STARTTLS (port 587).
                </label>
              </div>

              <hr className="border-slate-200" />

              <div>
                <label className="input-label" htmlFor="smtp-pin">PIN Anda untuk konfirmasi</label>
                <input id="smtp-pin" type="password" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Masukkan PIN Anda (6 digit)" className="input-field" maxLength={6} inputMode="numeric" pattern="[0-9]*" />
              </div>
            </div>

            <div className="flex gap-2 mt-5">
              <button onClick={() => { setShowForm(false); setPin(''); }} className="btn-secondary flex-1">Batal</button>
              <button onClick={handleSave} disabled={saving} className="btn-primary flex-1 inline-flex items-center justify-center gap-2">
                {saving ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Menyimpan...
                  </>
                ) : editingId ? 'Simpan Perubahan' : 'Tambah Server'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ Delete Confirmation Modal ═══ */}
      {deleteTarget && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 className="text-lg font-semibold text-rose-700 mb-2">Hapus Server Email</h3>
            <p className="text-slate-600 mb-4">
              Yakin ingin menghapus server <strong>{deleteTarget.nama}</strong>?
              Aksi ini tidak dapat dikembalikan.
            </p>
            <label className="input-label" htmlFor="pin-hapus-server">PIN Anda untuk konfirmasi</label>
            <input
              id="pin-hapus-server"
              type="password"
              value={deletePin}
              onChange={e => setDeletePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Masukkan PIN Anda (6 digit)"
              className="input-field mb-4"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
            />
            <div className="flex gap-2">
              <button onClick={() => { setDeleteTarget(null); setDeletePin(''); }} className="btn-secondary flex-1">Batal</button>
              <button onClick={handleDelete} disabled={!deletePin} className="btn-danger flex-1">Hapus</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Server Card component ────────────────────────────── */
function ServerCard({ server, onEdit, onDelete }) {
  return (
    <div className="border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3 animate-fade-in">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <span className={`badge ${server.tipe === 'primary' ? 'badge-success' : 'badge-warning'}`}>
            {server.tipe === 'primary' ? 'Utama' : 'Cadangan'}
          </span>
          <span className="font-semibold text-slate-900">{server.nama}</span>
          {!server.is_active && <span className="badge badge-neutral">Nonaktif</span>}
        </div>
        <div className="text-sm text-slate-500 space-y-0.5">
          <p><span className="text-slate-400">Host:</span> {server.smtp_host}:{server.smtp_port} {server.smtp_secure ? '(SSL)' : '(STARTTLS)'}</p>
          <p><span className="text-slate-400">Email:</span> {server.smtp_user}</p>
          {server.smtp_from && server.smtp_from !== server.smtp_user && (
            <p><span className="text-slate-400">From:</span> {server.smtp_from}</p>
          )}
          <p><span className="text-slate-400">Password:</span> {server.smtp_pass_masked || '••••••••'}</p>
        </div>
      </div>
      <div className="flex gap-2 flex-shrink-0">
        <button onClick={() => onEdit(server)} className="btn-secondary text-sm inline-flex items-center gap-1.5">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          Edit
        </button>
        <button onClick={() => onDelete(server)} className="btn-danger">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
          Hapus
        </button>
      </div>
    </div>
  );
}
