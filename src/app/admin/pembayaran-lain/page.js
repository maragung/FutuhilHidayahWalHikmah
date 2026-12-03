'use client';

import { useState, useEffect, useCallback } from 'react';
import { safeHexColor } from '@/lib/color';
import { createIdempotencyKey } from '@/lib/client-idempotency';
import { SkeletonTable, SkeletonForm } from '@/components/SkeletonLoader';

export default function PembayaranLainPage() {
  const [activeTab, setActiveTab] = useState('pembayaran');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pin, setPin] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Kegiatan state
  const [kegiatanList, setKegiatanList] = useState([]);
  const [kegiatanForm, setKegiatanForm] = useState({ nama_kegiatan: '', nominal: '', keterangan: '', gabung_saldo_utama: true });
  const [editKegiatan, setEditKegiatan] = useState(null);

  // Pembayaran state
  const [pembayaranList, setPembayaranList] = useState([]);
  const [santriList, setSantriList] = useState([]);
  const [santriSearch, setSantriSearch] = useState('');
  const [payForm, setPayForm] = useState({
    santri_id: '', kegiatan_id: '', nominal: '', metode_bayar: 'Tunai', keterangan: '', tgl_bayar: new Date().toISOString().split('T')[0]
  });
  const [settings, setSettings] = useState({
    warna_non_subsidi: '#04B816',
    warna_subsidi: '#045EB8',
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Delete state
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [editPayment, setEditPayment] = useState(null);
  const [showDetailPembayaran, setShowDetailPembayaran] = useState(false);
  const [detailPembayaran, setDetailPembayaran] = useState(null);

  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
  const warnaNonSubsidi = safeHexColor(settings.warna_non_subsidi, '#04B816');
  const warnaSubsidi = safeHexColor(settings.warna_subsidi, '#045EB8');

  const fetchKegiatan = useCallback(async () => {
    try {
      const res = await fetch('/api/kegiatan', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setKegiatanList(data.data || []);
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  const fetchPembayaran = useCallback(async (p = 1) => {
    try {
      const res = await fetch(`/api/pembayaran-lain?page=${p}&limit=20`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setPembayaranList(data.data || []);
        // Payload API memakai pagination bersarang: { total, halaman, limit, totalHalaman }
        setTotalPages(data.pagination?.totalHalaman || 1);
        setPage(data.pagination?.halaman || 1);
      }
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  // Ambil santri aktif sampai 500 baris agar tidak ada santri yang hilang dari dropdown
  const fetchSantri = useCallback(async () => {
    try {
      const res = await fetch('/api/santri?status=aktif&limit=500', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setSantriList(data.data || []);
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  useEffect(() => {
    Promise.all([fetchKegiatan(), fetchPembayaran(), fetchSantri()]).finally(() => setLoading(false));
  }, [fetchKegiatan, fetchPembayaran, fetchSantri]);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch('/api/pengaturan', {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success) {
          setSettings((prev) => ({ ...prev, ...data.data }));
        }
      } catch {}
    };

    if (token) fetchSettings();
  }, [token]);

  // Auto-fill nominal when kegiatan selected
  useEffect(() => {
    if (payForm.kegiatan_id) {
      const kegiatan = kegiatanList.find(k => k.id == payForm.kegiatan_id);
      if (kegiatan) {
        setPayForm(prev => ({ ...prev, nominal: kegiatan.nominal?.toString() || '' }));
      }
    }
  }, [payForm.kegiatan_id, kegiatanList]);

  const showPinFor = (action) => {
    setPendingAction(action);
    setPin('');
    setShowPinModal(true);
  };

  const handlePinConfirm = async () => {
    if (!pin) { setError('PIN wajib diisi'); return; }
    setShowPinModal(false);

    if (pendingAction === 'addKegiatan') await submitKegiatan();
    else if (pendingAction === 'editKegiatan') await submitEditKegiatan();
    else if (pendingAction === 'deleteKegiatan') await submitDeleteKegiatan();
    else if (pendingAction === 'addPembayaran') await submitPembayaran();
    else if (pendingAction === 'editPembayaran') await submitEditPembayaran();
    else if (pendingAction === 'deletePembayaran') await submitDeletePembayaran();

    setPendingAction(null);
  };

  // === KEGIATAN HANDLERS ===
  const handleAddKegiatan = (e) => {
    e.preventDefault();
    if (!kegiatanForm.nama_kegiatan || !kegiatanForm.nominal) {
      setError('Nama kegiatan dan nominal wajib diisi');
      return;
    }
    showPinFor('addKegiatan');
  };

  const submitKegiatan = async () => {
    setError(''); setSuccess('');
    setActionLoading(true);
    try {
      const res = await fetch('/api/kegiatan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-idempotency-key': createIdempotencyKey('kegiatan') },
        body: JSON.stringify({ ...kegiatanForm, pin })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Kegiatan berhasil ditambahkan!');
        setKegiatanForm({ nama_kegiatan: '', nominal: '', keterangan: '', gabung_saldo_utama: true });
        fetchKegiatan();
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menambahkan kegiatan');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStartEditKegiatan = (k) => {
    setEditKegiatan({ id: k.id, nama_kegiatan: k.nama_kegiatan, nominal: k.nominal, keterangan: k.keterangan || '', is_active: k.is_active, gabung_saldo_utama: k.gabung_saldo_utama !== false });
  };

  const handleSaveEditKegiatan = () => {
    if (!editKegiatan.nama_kegiatan || !editKegiatan.nominal) {
      setError('Nama kegiatan dan nominal wajib diisi');
      return;
    }
    showPinFor('editKegiatan');
  };

  const submitEditKegiatan = async () => {
    setError(''); setSuccess('');
    setActionLoading(true);
    try {
      const res = await fetch(`/api/kegiatan/${editKegiatan.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...editKegiatan, pin })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Kegiatan berhasil diperbarui!');
        setEditKegiatan(null);
        fetchKegiatan();
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal memperbarui kegiatan');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteKegiatan = (k) => {
    setDeleteTarget({ type: 'kegiatan', id: k.id, name: k.nama_kegiatan });
    showPinFor('deleteKegiatan');
  };

  const submitDeleteKegiatan = async () => {
    setError(''); setSuccess('');
    setActionLoading(true);
    try {
      const res = await fetch(`/api/kegiatan/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ pin })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Kegiatan berhasil dihapus!');
        setDeleteTarget(null);
        fetchKegiatan();
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menghapus kegiatan');
    } finally {
      setActionLoading(false);
    }
  };

  // === PEMBAYARAN HANDLERS ===
  const handleAddPembayaran = (e) => {
    e.preventDefault();
    if (!payForm.santri_id || !payForm.kegiatan_id || !payForm.nominal) {
      setError('Santri, kegiatan, dan nominal wajib diisi');
      return;
    }
    showPinFor('addPembayaran');
  };

  const submitPembayaran = async () => {
    setError(''); setSuccess('');
    setActionLoading(true);
    try {
      const res = await fetch('/api/pembayaran-lain', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-client-timezone': Intl.DateTimeFormat().resolvedOptions().timeZone,
          'x-client-tz-offset': String(-new Date().getTimezoneOffset()),
          'x-idempotency-key': createIdempotencyKey('pbl')
        },
        body: JSON.stringify({ ...payForm, pin })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(`Pembayaran berhasil! Invoice: ${data.data?.kode_invoice || '-'}`);
        setPayForm({ santri_id: '', kegiatan_id: '', nominal: '', metode_bayar: 'Tunai', keterangan: '', tgl_bayar: new Date().toISOString().split('T')[0] });
        fetchPembayaran(1);
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menyimpan pembayaran');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeletePembayaran = (p) => {
    setDeleteTarget({ type: 'pembayaran', id: p.id, name: p.kode_invoice });
    showPinFor('deletePembayaran');
  };

  const handleStartEditPembayaran = (p) => {
    setEditPayment({
      id: p.id,
      kode_invoice: p.kode_invoice,
      nominal: p.nominal,
      metode_bayar: p.metode_bayar || 'Tunai',
      keterangan: p.keterangan || '',
      tgl_bayar: p.tgl_bayar ? new Date(p.tgl_bayar).toISOString().slice(0, 10) : '',
    });
  };

  const submitEditPembayaran = async () => {
    if (!editPayment) return;
    setError(''); setSuccess('');
    setActionLoading(true);
    try {
      const res = await fetch(`/api/pembayaran-lain/${editPayment.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          nominal: parseFloat(editPayment.nominal),
          metode_bayar: editPayment.metode_bayar,
          keterangan: editPayment.keterangan,
          tgl_bayar: editPayment.tgl_bayar,
          pin,
        })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Pembayaran berhasil diperbarui!');
        setEditPayment(null);
        fetchPembayaran(page);
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal memperbarui pembayaran');
    } finally {
      setActionLoading(false);
    }
  };

  const submitDeletePembayaran = async () => {
    setError(''); setSuccess('');
    setActionLoading(true);
    try {
      const res = await fetch(`/api/pembayaran-lain/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ pin })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Pembayaran berhasil dihapus!');
        setDeleteTarget(null);
        fetchPembayaran(page);
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menghapus pembayaran');
    } finally {
      setActionLoading(false);
    }
  };

  const formatCurrency = (v) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(v || 0);
  const formatDate = (d) => d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';

  // Filter santri sisi client (mencari nama/NIK/no. absen pada dropdown berisi banyak santri)
  const filteredSantriList = (() => {
    const q = santriSearch.trim().toLowerCase();
    if (!q) return santriList;
    return santriList.filter((s) =>
      String(s.nama_lengkap || '').toLowerCase().includes(q) ||
      String(s.nik || '').includes(q) ||
      String(s.no_absen || '').includes(q)
    );
  })();
  // Santri yang sudah dipilih tetap tampil walau tidak lolos filter pencarian
  const pilihanSantri =
    payForm.santri_id && !filteredSantriList.some((s) => String(s.id) === String(payForm.santri_id))
      ? [...filteredSantriList, santriList.find((s) => String(s.id) === String(payForm.santri_id))].filter(Boolean)
      : filteredSantriList;

  if (loading) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div>
          <h1 className="page-title">Pembayaran Lain</h1>
          <p className="page-subtitle">Kelola kegiatan dan pembayaran non-SPP</p>
        </div>
        <SkeletonForm fields={4} />
        <SkeletonTable rows={6} cols={7} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Pembayaran Lain</h1>
          <p className="page-subtitle">Kelola kegiatan dan pembayaran non-SPP</p>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-rose-700">
          {error}
          <button onClick={() => setError('')} className="ml-2 shrink-0" title="Tutup"><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
        </div>
      )}
      {success && (
        <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg text-primary-700">
          {success}
          <button onClick={() => setSuccess('')} className="ml-2 shrink-0" title="Tutup"><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-slate-200">
        <button
          onClick={() => setActiveTab('pembayaran')}
          className={`px-4 py-2 font-medium transition ${activeTab === 'pembayaran' ? 'text-primary-700 border-b-2 border-primary-600' : 'text-slate-500 hover:text-slate-700'}`}
        >
          Pembayaran
        </button>
        <button
          onClick={() => setActiveTab('kegiatan')}
          className={`px-4 py-2 font-medium transition ${activeTab === 'kegiatan' ? 'text-primary-700 border-b-2 border-primary-600' : 'text-slate-500 hover:text-slate-700'}`}
        >
          Kegiatan
        </button>
      </div>

      {activeTab === 'kegiatan' && (
        <div className="space-y-6">
          {/* Add Kegiatan Form */}
          <div className="card animate-fade-in">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Tambah Kegiatan</h3>
            <form onSubmit={handleAddKegiatan} className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="input-label" htmlFor="kegiatan-nama">Nama Kegiatan</label>
                <input
                  id="kegiatan-nama"
                  type="text"
                  value={kegiatanForm.nama_kegiatan}
                  onChange={(e) => setKegiatanForm({ ...kegiatanForm, nama_kegiatan: e.target.value })}
                  placeholder="Nama Kegiatan"
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="input-label" htmlFor="kegiatan-nominal">Nominal (Rp)</label>
                <input
                  id="kegiatan-nominal"
                  type="number"
                  value={kegiatanForm.nominal}
                  onChange={(e) => setKegiatanForm({ ...kegiatanForm, nominal: e.target.value })}
                  placeholder="Nominal (Rp)"
                  className="input-field"
                  required
                />
                <p className="help-text">Nominal: {kegiatanForm.nominal ? formatCurrency(parseInt(kegiatanForm.nominal, 10) || 0) : '-'}</p>
              </div>
              <div>
                <label className="input-label" htmlFor="kegiatan-keterangan">Keterangan</label>
                <input
                  id="kegiatan-keterangan"
                  type="text"
                  value={kegiatanForm.keterangan}
                  onChange={(e) => setKegiatanForm({ ...kegiatanForm, keterangan: e.target.value })}
                  placeholder="Keterangan (opsional)"
                  className="input-field"
                />
              </div>
              <label className="md:col-span-3 flex items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer hover:border-primary-400 transition-colors">
                <input
                  type="checkbox"
                  checked={kegiatanForm.gabung_saldo_utama}
                  onChange={(e) => setKegiatanForm({ ...kegiatanForm, gabung_saldo_utama: e.target.checked })}
                  className="w-4 h-4 accent-primary-600"
                />
                <span className="flex-1">
                  <span className="block text-sm font-medium text-slate-700">Gabung Saldo Utama</span>
                  <span className="block text-xs text-slate-500">Jika tidak dicentang, dana kegiatan dipisahkan dari saldo utama</span>
                </span>
              </label>
              <div className="md:col-span-3">
                <button type="submit" className="btn-primary" disabled={actionLoading}>{actionLoading ? 'Menyimpan...' : 'Tambah Kegiatan'}</button>
              </div>
            </form>
          </div>

          {/* Kegiatan List */}
          <div className="card animate-fade-in">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Daftar Kegiatan</h3>
            {kegiatanList.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-icon">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                  </svg>
                </div>
                <p className="text-sm font-medium text-slate-600">Belum ada kegiatan</p>
                <p className="mt-1 text-xs text-slate-400">Tambahkan kegiatan terlebih dahulu melalui formulir di atas</p>
              </div>
            ) : (
              <div className="table-container">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-header table-cell text-left">Nama Kegiatan</th>
                      <th className="table-header table-cell text-right">Nominal</th>
                      <th className="table-header table-cell text-left">Keterangan</th>
                      <th className="table-header table-cell text-left">Status</th>
                      <th className="table-header table-cell text-left">Admin</th>
                      <th className="table-header table-cell text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kegiatanList.map(k => (
                      <tr key={k.id} className="table-row">
                        {editKegiatan?.id === k.id ? (
                          <>
                            <td className="table-cell">
                              <input
                                type="text"
                                value={editKegiatan.nama_kegiatan} aria-label="Nama Kegiatan"
                                onChange={(e) => setEditKegiatan({ ...editKegiatan, nama_kegiatan: e.target.value })}
                                className="input-field text-sm"
                              />
                            </td>
                            <td className="table-cell">
                              <input
                                type="number"
                                value={editKegiatan.nominal} aria-label="Nominal"
                                onChange={(e) => setEditKegiatan({ ...editKegiatan, nominal: e.target.value })}
                                className="input-field text-sm"
                              />
                            </td>
                            <td className="table-cell">
                              <input
                                type="text"
                                value={editKegiatan.keterangan} aria-label="Keterangan"
                                onChange={(e) => setEditKegiatan({ ...editKegiatan, keterangan: e.target.value })}
                                className="input-field text-sm"
                              />
                            </td>
                            <td className="table-cell">
                              <select
                                value={editKegiatan.is_active ? '1' : '0'} aria-label="Status"
                                onChange={(e) => setEditKegiatan({ ...editKegiatan, is_active: e.target.value === '1' })}
                                className="input-field text-sm"
                              >
                                <option value="1">Aktif</option>
                                <option value="0">Nonaktif</option>
                              </select>
                              <select
                                value={editKegiatan.gabung_saldo_utama ? '1' : '0'} aria-label="Gabung Saldo Utama"
                                onChange={(e) => setEditKegiatan({ ...editKegiatan, gabung_saldo_utama: e.target.value === '1' })}
                                className="input-field text-sm mt-2"
                              >
                                <option value="1">Gabung saldo utama</option>
                                <option value="0">Pisah dana</option>
                              </select>
                            </td>
                            <td className="table-cell">-</td>
                            <td className="table-cell text-center">
                              <div className="flex gap-1 justify-center">
                                <button onClick={handleSaveEditKegiatan} className="btn-primary text-xs !py-1 !px-2" disabled={actionLoading}>{actionLoading ? 'Menyimpan...' : 'Simpan'}</button>
                                <button onClick={() => setEditKegiatan(null)} className="btn-secondary text-xs !py-1 !px-2">Batal</button>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="table-cell font-medium text-slate-900">{k.nama_kegiatan}</td>
                            <td className="table-cell text-right whitespace-nowrap font-medium">{formatCurrency(k.nominal)}</td>
                            <td className="table-cell">{k.keterangan || '-'}</td>
                            <td className="table-cell">
                              <span className={`badge ${k.is_active ? 'badge-success' : 'badge-danger'}`}>
                                {k.is_active ? 'Aktif' : 'Nonaktif'}
                              </span>
                              <div className="text-xs text-slate-500 mt-1">{k.gabung_saldo_utama ? 'Gabung saldo' : 'Pisah dana'}</div>
                            </td>
                            <td className="table-cell">{k.admin?.nama_lengkap || '-'}</td>
                            <td className="table-cell text-center">
                              <div className="flex gap-1 justify-center">
                                <button onClick={() => handleStartEditKegiatan(k)} className="text-sky-600 hover:text-sky-800 text-xs font-medium">Edit</button>
                                <button onClick={() => handleDeleteKegiatan(k)} className="text-rose-600 hover:text-rose-800 text-xs font-medium">Hapus</button>
                              </div>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'pembayaran' && (
        <div className="space-y-6">
          {/* Payment Form */}
          <div className="card animate-fade-in">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Catat Pembayaran</h3>
            <form onSubmit={handleAddPembayaran} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="input-label">Santri</label>
                  <input
                    type="text"
                    value={santriSearch}
                    onChange={(e) => setSantriSearch(e.target.value)}
                    placeholder="Cari nama / NIK / no. absen santri..."
                    className="input-field mb-2"
                  />
                  <select
                    value={payForm.santri_id}
                    onChange={(e) => setPayForm({ ...payForm, santri_id: e.target.value })}
                    className="input-field"
                    required
                  >
                    <option value="">-- Pilih Santri --</option>
                    {pilihanSantri.map(s => (
                      <option key={s.id} value={s.id}>{s.is_subsidi ? '[Subsidi]' : '[Non Subsidi]'} {s.nama_lengkap} ({s.nik})</option>
                    ))}
                  </select>
                  {payForm.santri_id && (
                    <p className="text-xs mt-1" style={{ color: santriList.find((s) => String(s.id) === String(payForm.santri_id))?.is_subsidi ? warnaSubsidi : warnaNonSubsidi }}>
                      {santriList.find((s) => String(s.id) === String(payForm.santri_id))?.is_subsidi ? 'Kategori: Subsidi' : 'Kategori: Non Subsidi'}
                    </p>
                  )}
                </div>
                <div>
                  <label className="input-label">Kegiatan</label>
                  <select
                    value={payForm.kegiatan_id}
                    onChange={(e) => setPayForm({ ...payForm, kegiatan_id: e.target.value })}
                    className="input-field"
                    required
                  >
                    <option value="">-- Pilih Kegiatan --</option>
                    {kegiatanList.filter(k => k.is_active).map(k => (
                      <option key={k.id} value={k.id}>{k.nama_kegiatan} - {formatCurrency(k.nominal)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="input-label">Nominal</label>
                  <input
                    type="number"
                    value={payForm.nominal}
                    onChange={(e) => setPayForm({ ...payForm, nominal: e.target.value })}
                    placeholder="Nominal pembayaran"
                    className="input-field bg-slate-100"
                    readOnly
                    required
                  />
                  <p className="help-text">Nominal: {payForm.nominal ? formatCurrency(parseInt(payForm.nominal, 10) || 0) : '-'}</p>
                </div>
                <div>
                  <label className="input-label">Metode Bayar</label>
                  <select
                    value={payForm.metode_bayar}
                    onChange={(e) => setPayForm({ ...payForm, metode_bayar: e.target.value })}
                    className="input-field"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="Transfer">Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="input-label">Tanggal Bayar</label>
                  <input type="date" value={payForm.tgl_bayar} onChange={(e) => setPayForm({ ...payForm, tgl_bayar: e.target.value })} className="input-field" required />
                  <p className="help-text">Boleh diisi tanggal lampau untuk pencatatan data lama</p>
                </div>
              </div>
              <div>
                <label className="input-label">Keterangan (opsional)</label>
                <input
                  type="text"
                  value={payForm.keterangan}
                  onChange={(e) => setPayForm({ ...payForm, keterangan: e.target.value })}
                  placeholder="Keterangan tambahan"
                  className="input-field"
                />
              </div>
              <button type="submit" className="btn-primary" disabled={actionLoading}>{actionLoading ? 'Menyimpan...' : 'Simpan Pembayaran'}</button>
            </form>
          </div>

          {/* Pembayaran List */}
          <div className="card animate-fade-in">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Riwayat Pembayaran Lain</h3>
            {pembayaranList.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-icon">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <p className="text-sm font-medium text-slate-600">Belum ada data pembayaran</p>
                <p className="mt-1 text-xs text-slate-400">Pembayaran non-SPP yang dicatat akan tampil di sini</p>
              </div>
            ) : (
              <>
                <div className="table-container">
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className="table-header table-cell text-left">Invoice</th>
                        <th className="table-header table-cell text-left">Tanggal</th>
                        <th className="table-header table-cell text-left">Santri</th>
                        <th className="table-header table-cell text-left">Kegiatan</th>
                        <th className="table-header table-cell text-right">Nominal</th>
                        <th className="table-header table-cell text-left">Metode</th>
                        <th className="table-header table-cell text-left">Admin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pembayaranList.map(p => (
                        <tr
                          key={p.id}
                          className="table-row cursor-pointer"
                          onClick={() => { setDetailPembayaran(p); setShowDetailPembayaran(true); }}
                        >
                          <td className="table-cell font-mono text-xs whitespace-nowrap">{p.kode_invoice}</td>
                          <td className="table-cell whitespace-nowrap">{formatDate(p.tgl_bayar)}</td>
                          <td className="table-cell font-medium" style={{ color: p.santri?.is_subsidi ? warnaSubsidi : warnaNonSubsidi }}>
                            {p.santri?.nama_lengkap || '-'}
                          </td>
                          <td className="table-cell">{p.kegiatan?.nama_kegiatan || '-'}</td>
                          <td className="table-cell text-right whitespace-nowrap font-medium text-primary-700">{formatCurrency(p.nominal)}</td>
                          <td className="table-cell">
                            <span className={`badge ${p.metode_bayar === 'Tunai' ? 'badge-info' : 'badge-warning'}`}>
                              {p.metode_bayar}
                            </span>
                          </td>
                          <td className="table-cell">{p.admin?.nama_lengkap || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex justify-center items-center gap-2 mt-4 pt-4 border-t border-slate-200">
                    <button
                      onClick={() => fetchPembayaran(page - 1)}
                      disabled={page <= 1}
                      className="btn-secondary text-sm !py-1"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg> Sebelumnya
                    </button>
                    <span className="text-sm text-slate-500">
                      Halaman {page} / {totalPages}
                    </span>
                    <button
                      onClick={() => fetchPembayaran(page + 1)}
                      disabled={page >= totalPages}
                      className="btn-secondary text-sm !py-1"
                    >
                      Berikutnya <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Detail Pembayaran Modal */}
      {showDetailPembayaran && detailPembayaran && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md">
            <div className="flex items-start justify-between gap-3 mb-5">
              <div className="flex items-center gap-3">
                <div className="icon-tile bg-primary-50 text-primary-600">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
                </div>
                <div>
                  <p className="font-semibold text-slate-900">{detailPembayaran.santri?.nama_lengkap || '-'}</p>
                  <p className="text-xs text-slate-500 font-mono">{detailPembayaran.kode_invoice}</p>
                </div>
              </div>
              <button onClick={() => setShowDetailPembayaran(false)} className="text-slate-400 hover:text-slate-600 transition-colors" title="Tutup"><svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-slate-500">Tanggal</p>
                  <p className="font-medium text-slate-900">{formatDate(detailPembayaran.tgl_bayar)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Metode</p>
                  <span className={`badge ${detailPembayaran.metode_bayar === 'Tunai' ? 'badge-info' : 'badge-warning'}`}>{detailPembayaran.metode_bayar}</span>
                </div>
                <div>
                  <p className="text-slate-500">Kegiatan</p>
                  <p className="font-medium text-slate-900">{detailPembayaran.kegiatan?.nama_kegiatan || '-'}</p>
                </div>
                <div>
                  <p className="text-slate-500">Nominal</p>
                  <p className="font-semibold text-primary-600 text-base">{formatCurrency(detailPembayaran.nominal)}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-slate-500">Keterangan</p>
                  <p className="font-medium text-slate-900">{detailPembayaran.keterangan || '-'}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-slate-500">Dicatat oleh</p>
                  <p className="font-medium text-slate-900">{detailPembayaran.admin?.nama_lengkap || '-'}</p>
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => { handleStartEditPembayaran(detailPembayaran); setShowDetailPembayaran(false); }}
                  className="btn-secondary flex-1"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg> Edit
                </button>
                <button
                  onClick={() => { handleDeletePembayaran(detailPembayaran); setShowDetailPembayaran(false); }}
                  className="btn-danger flex-1"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg> Hapus
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PIN Modal */}
      {showPinModal && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md">
            <h3 className="text-lg font-semibold text-slate-900 mb-1">Verifikasi PIN</h3>
            {deleteTarget && (
              <p className="text-sm text-slate-600 mb-2">
                Hapus {deleteTarget.type === 'kegiatan' ? 'kegiatan' : 'pembayaran'}: <strong>{deleteTarget.name}</strong>?
              </p>
            )}
            <p className="text-sm text-slate-500 mb-4">Masukkan PIN untuk melanjutkan.</p>
            <label className="input-label" htmlFor="pin-verifikasi">PIN <span className="text-rose-500">*</span></label>
            <input
              id="pin-verifikasi"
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
                onClick={() => { setShowPinModal(false); setPin(''); setDeleteTarget(null); setPendingAction(null); }}
                className="btn-secondary flex-1"
                disabled={actionLoading}
              >
                Batal
              </button>
              <button
                onClick={handlePinConfirm}
                disabled={actionLoading || !pin}
                className="btn-primary flex-1"
              >
                {actionLoading ? 'Memproses...' : 'Konfirmasi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editPayment && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md space-y-3">
            <h3 className="text-lg font-semibold text-slate-900">Edit Pembayaran Lain</h3>
            <p className="text-xs text-slate-500">Invoice: {editPayment.kode_invoice}</p>
            <div>
              <label className="input-label" htmlFor="edit-nominal">Nominal</label>
              <input id="edit-nominal" type="number" className="input-field" value={editPayment.nominal} onChange={(e) => setEditPayment({ ...editPayment, nominal: e.target.value })} />
              <p className="help-text">Nominal: {formatCurrency(parseFloat(editPayment.nominal) || 0)}</p>
            </div>
            <div>
              <label className="input-label" htmlFor="edit-metode">Metode Bayar</label>
              <select id="edit-metode" className="input-field" value={editPayment.metode_bayar} onChange={(e) => setEditPayment({ ...editPayment, metode_bayar: e.target.value })}>
                <option value="Tunai">Tunai</option>
                <option value="Transfer">Transfer</option>
              </select>
            </div>
            <div>
              <label className="input-label" htmlFor="edit-tanggal">Tanggal Bayar</label>
              <input id="edit-tanggal" type="date" className="input-field" value={editPayment.tgl_bayar || ''} onChange={(e) => setEditPayment({ ...editPayment, tgl_bayar: e.target.value })} />
              <p className="help-text">Boleh diisi tanggal lampau untuk pencatatan data lama</p>
            </div>
            <div>
              <label className="input-label" htmlFor="edit-keterangan">Keterangan</label>
              <input id="edit-keterangan" className="input-field" value={editPayment.keterangan || ''} onChange={(e) => setEditPayment({ ...editPayment, keterangan: e.target.value })} placeholder="Keterangan (opsional)" />
            </div>
            <div className="flex gap-2">
              <button className="btn-secondary flex-1" onClick={() => setEditPayment(null)}>Batal</button>
              <button className="btn-primary flex-1" onClick={() => showPinFor('editPembayaran')} disabled={actionLoading}>{actionLoading ? 'Menyimpan...' : 'Simpan'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
