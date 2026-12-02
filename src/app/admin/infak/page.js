'use client';

import { useState, useEffect } from 'react';
import { SkeletonTable } from '@/components/SkeletonLoader';
import { createIdempotencyKey } from '@/lib/client-idempotency';

export default function InfakPage() {
  const [loading, setLoading] = useState(false);
  const [infakList, setInfakList] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    nama_donatur: '',
    nominal: '',
    catatan: '',
    tgl_terima: new Date().toISOString().split('T')[0],
  });
  const [pin, setPin] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pagination, setPagination] = useState({ total: 0, halaman: 1, totalHalaman: 1 });
  const [selectedInfak, setSelectedInfak] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [detailInfak, setDetailInfak] = useState(null);

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0
    }).format(amount || 0);
  };

  const formatDate = (date) => {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(date));
  };

  useEffect(() => {
    fetchInfak();
  }, [pagination.halaman]);

  const fetchInfak = async () => {
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    
    try {
      const res = await fetch(`/api/infak?page=${pagination.halaman}&limit=15`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setInfakList(data.data);
        setPagination(data.pagination);
      }
    } catch (err) {
      setError('Gagal memuat data infak');
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    setError('');

    if (!formData.nama_donatur || !formData.nominal) {
      setError('Nama donatur dan nominal wajib diisi');
      return;
    }

    setShowPinModal(true);
    setPin('');
  };

  const handleSubmit = async () => {
    if (!pin) {
      setError('PIN wajib diisi');
      return;
    }

    setError('');
    setSuccess('');
    setLoading(true);
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch('/api/infak', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-client-timezone': Intl.DateTimeFormat().resolvedOptions().timeZone,
          'x-client-tz-offset': String(-new Date().getTimezoneOffset()),
          'x-idempotency-key': createIdempotencyKey('infak')
        },
        body: JSON.stringify({
          nama_donatur: formData.nama_donatur,
          nominal: parseFloat(formData.nominal),
          catatan: formData.catatan,
          tgl_terima: formData.tgl_terima,
          pin,
        })
      });

      const data = await res.json();

      if (data.success) {
        setSuccess('Infak/sedekah berhasil dicatat!');
        setShowForm(false);
        setShowPinModal(false);
        setPin('');
        setFormData({ nama_donatur: '', nominal: '', catatan: '', tgl_terima: new Date().toISOString().split('T')[0] });
        fetchInfak();
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal menyimpan infak');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateInfak = async () => {
    if (!selectedInfak?.pin_edit) {
      setError('PIN wajib diisi');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`/api/infak/${selectedInfak.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          nama_donatur: selectedInfak.nama_donatur,
          nominal: parseFloat(selectedInfak.nominal),
          catatan: selectedInfak.catatan,
          tgl_terima: selectedInfak.tgl_terima,
          pin: selectedInfak.pin_edit,
        })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Data infak berhasil diperbarui');
        setShowEditModal(false);
        setSelectedInfak(null);
        fetchInfak();
      } else {
        setError(data.pesan);
      }
    } catch {
      setError('Gagal memperbarui data infak');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteInfak = async () => {
    if (!selectedInfak?.pin_delete) {
      setError('PIN wajib diisi');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`/api/infak/${selectedInfak.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ pin: selectedInfak.pin_delete })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Data infak berhasil dihapus');
        setShowDeleteModal(false);
        setSelectedInfak(null);
        fetchInfak();
      } else {
        setError(data.pesan);
      }
    } catch {
      setError('Gagal menghapus data infak');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Infak & Sedekah</h1>
          <p className="text-gray-500">Catat pemasukan infak dan sedekah</p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="btn btn-primary inline-flex items-center gap-1.5"
        >
          {showForm ? (
            <>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              Tutup
            </>
          ) : (
            <>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Tambah Infak
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
          {error}
          <button onClick={() => setError('')} aria-label="Tutup" className="ml-2 text-red-700 hover:text-red-900">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {success && (
        <div className="p-4 bg-green-50 border border-green-200 rounded-lg text-green-700">
          {success}
          <button onClick={() => setSuccess('')} aria-label="Tutup" className="ml-2 text-green-700 hover:text-green-900">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Form Tambah Infak */}
      {showForm && (
        <div className="card">
          <h3 className="font-semibold text-gray-800 mb-4">Tambah Infak/Sedekah Baru</h3>
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nama Donatur <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={formData.nama_donatur}
                onChange={(e) => setFormData({ ...formData, nama_donatur: e.target.value })}
                placeholder="Nama lengkap donatur"
                className="input-field"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nominal <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                value={formData.nominal}
                onChange={(e) => setFormData({ ...formData, nominal: e.target.value })}
                placeholder="Jumlah nominal"
                min="0"
                step="1000"
                className="input-field"
                required
              />
              {formData.nominal !== '' && (
                <p className="help-text">
                  Rp {new Intl.NumberFormat('id-ID').format(Number(formData.nominal) || 0)}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Tanggal Terima <span className="text-red-500">*</span>
              </label>
              <input type="date" value={formData.tgl_terima} onChange={(e) => setFormData({ ...formData, tgl_terima: e.target.value })} className="input-field" required />
              <p className="text-xs text-gray-500 mt-1">Boleh diisi tanggal lampau untuk pencatatan data lama</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Catatan
              </label>
              <textarea
                value={formData.catatan}
                onChange={(e) => setFormData({ ...formData, catatan: e.target.value })}
                placeholder="Keterangan tambahan (opsional)"
                rows="3"
                className="input-field"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={loading}
                className="btn btn-primary"
              >
                {loading ? 'Menyimpan...' : 'Simpan'}
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="btn btn-secondary"
              >
                Batal
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Daftar Infak */}
      <div className="card animate-fade-in">
        <h3 className="font-semibold text-gray-800 mb-4">Riwayat Infak & Sedekah</h3>
        
        {loading && !showForm ? (
          <SkeletonTable rows={5} cols={6} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="table-header">
                    <th className="px-4 py-3 text-left">Kode</th>
                    <th className="px-4 py-3 text-left">Tanggal</th>
                    <th className="px-4 py-3 text-left">Nama Donatur</th>
                    <th className="px-4 py-3 text-right">Nominal</th>
                    <th className="px-4 py-3 text-left">Catatan</th>
                    <th className="px-4 py-3 text-left">Penerima</th>
                  </tr>
                </thead>
                <tbody>
                  {infakList.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="py-10">
                        <div className="empty-state">
                          <svg className="w-12 h-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
                          </svg>
                          <p className="mt-3 text-sm font-medium text-gray-600">Belum ada data infak/sedekah</p>
                          <p className="mt-1 text-xs text-gray-400">Gunakan tombol Tambah Infak untuk mencatat infak pertama</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    infakList.map((infak) => (
                      <tr
                        key={infak.id}
                        className="table-row cursor-pointer hover:bg-green-50"
                        onClick={() => { setDetailInfak(infak); setShowDetailModal(true); }}
                      >
                        <td className="px-4 py-3 font-mono text-sm">{infak.kode_transaksi}</td>
                        <td className="px-4 py-3 text-sm">{formatDate(infak.tgl_terima)}</td>
                        <td className="px-4 py-3">{infak.nama_donatur}</td>
                        <td className="px-4 py-3 text-right font-semibold text-green-600">
                          {formatCurrency(infak.nominal)}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-600">
                          {infak.catatan || '-'}
                        </td>
                        <td className="px-4 py-3 text-sm">{infak.admin?.nama_lengkap || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {pagination.totalHalaman > 1 && (
              <div className="flex justify-center gap-2 mt-4">
                <button
                  onClick={() => setPagination({ ...pagination, halaman: pagination.halaman - 1 })}
                  disabled={pagination.halaman === 1}
                  className="px-4 py-2 border rounded-lg disabled:opacity-50"
                >
                  ← Sebelumnya
                </button>
                <span className="px-4 py-2">
                  Halaman {pagination.halaman} dari {pagination.totalHalaman}
                </span>
                <button
                  onClick={() => setPagination({ ...pagination, halaman: pagination.halaman + 1 })}
                  disabled={pagination.halaman === pagination.totalHalaman}
                  className="px-4 py-2 border rounded-lg disabled:opacity-50"
                >
                  Selanjutnya →
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Detail Modal */}
      {showDetailModal && detailInfak && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg max-w-md w-full overflow-hidden">
            <div className="bg-green-600 p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center">
                  <svg className="w-6 h-6 text-green-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
                  </svg>
                </div>
                <div>
                  <p className="text-white font-semibold">{detailInfak.nama_donatur}</p>
                  <p className="text-green-100 text-sm font-mono">{detailInfak.kode_transaksi}</p>
                </div>
              </div>
              <button onClick={() => setShowDetailModal(false)} aria-label="Tutup" className="text-white hover:text-green-200">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-gray-500">Tanggal</p>
                  <p className="font-medium">{formatDate(detailInfak.tgl_terima)}</p>
                </div>
                <div>
                  <p className="text-gray-500">Nominal</p>
                  <p className="font-semibold text-green-600 text-base">{formatCurrency(detailInfak.nominal)}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-gray-500">Catatan</p>
                  <p className="font-medium">{detailInfak.catatan || '-'}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-gray-500">Dicatat oleh</p>
                  <p className="font-medium">{detailInfak.admin?.nama_lengkap || '-'}</p>
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => { setSelectedInfak({ ...detailInfak, pin_edit: '' }); setShowEditModal(true); setShowDetailModal(false); }}
                  className="btn btn-secondary flex-1 inline-flex items-center justify-center gap-1.5"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
                  </svg>
                  Edit
                </button>
                <button
                  onClick={() => { setSelectedInfak({ ...detailInfak, pin_delete: '' }); setShowDeleteModal(true); setShowDetailModal(false); }}
                  className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  Hapus
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PIN Modal */}
      {showPinModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 max-w-md w-full">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Verifikasi PIN</h3>
            <p className="text-gray-600 mb-4">Masukkan PIN untuk mencatat infak/sedekah.</p>
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Masukkan PIN (6 digit)"
              className="input-field mb-4"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={() => { setShowPinModal(false); setPin(''); }}
                className="btn btn-secondary flex-1"
              >
                Batal
              </button>
              <button
                onClick={handleSubmit}
                disabled={loading || !pin}
                className="btn btn-primary flex-1"
              >
                {loading ? 'Menyimpan...' : 'Konfirmasi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showEditModal && selectedInfak && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 max-w-lg w-full space-y-3">
            <h3 className="text-lg font-semibold text-gray-800">Edit Infak/Sedekah</h3>
            <div>
              <label className="input-label" htmlFor="edit-nama">Nama Donatur</label>
              <input id="edit-nama" className="input-field" value={selectedInfak.nama_donatur || ''} onChange={(e) => setSelectedInfak({ ...selectedInfak, nama_donatur: e.target.value })} />
            </div>
            <div>
              <label className="input-label" htmlFor="edit-nominal">Nominal</label>
              <input id="edit-nominal" type="number" className="input-field" value={selectedInfak.nominal || ''} onChange={(e) => setSelectedInfak({ ...selectedInfak, nominal: e.target.value })} />
            </div>
            <div>
              <label className="input-label" htmlFor="edit-catatan">Catatan</label>
              <textarea id="edit-catatan" className="input-field" value={selectedInfak.catatan || ''} onChange={(e) => setSelectedInfak({ ...selectedInfak, catatan: e.target.value })} rows={3} />
            </div>
            <div>
              <label className="input-label" htmlFor="edit-tanggal">Tanggal Terima</label>
              <input id="edit-tanggal" type="date" className="input-field" value={selectedInfak.tgl_terima ? String(selectedInfak.tgl_terima).substring(0, 10) : ''} onChange={(e) => setSelectedInfak({ ...selectedInfak, tgl_terima: e.target.value })} />
            </div>
            <div>
              <label className="input-label" htmlFor="edit-pin">PIN</label>
              <input id="edit-pin" type="password" className="input-field" placeholder="PIN" value={selectedInfak.pin_edit || ''} onChange={(e) => setSelectedInfak({ ...selectedInfak, pin_edit: e.target.value })} />
            </div>
            <div className="flex gap-2 pt-1">
              <button className="btn btn-secondary flex-1" onClick={() => { setShowEditModal(false); setSelectedInfak(null); }}>Batal</button>
              <button className="btn btn-primary flex-1" onClick={handleUpdateInfak} disabled={loading}>{loading ? 'Menyimpan...' : 'Simpan'}</button>
            </div>
          </div>
        </div>
      )}

      {showDeleteModal && selectedInfak && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 max-w-md w-full space-y-3">
            <h3 className="text-lg font-semibold text-gray-800">Hapus Infak/Sedekah</h3>
            <div className="flex items-start gap-2.5 rounded-lg bg-red-50 border border-red-100 p-3">
              <svg className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
              <p className="text-sm text-red-700 font-medium">Hapus transaksi <strong>{selectedInfak.kode_transaksi}</strong>?</p>
            </div>
            <input type="password" className="input-field" placeholder="PIN" value={selectedInfak.pin_delete || ''} onChange={(e) => setSelectedInfak({ ...selectedInfak, pin_delete: e.target.value })} />
            <div className="flex gap-2">
              <button className="btn btn-secondary flex-1" onClick={() => { setShowDeleteModal(false); setSelectedInfak(null); }}>Batal</button>
              <button className="btn btn-danger flex-1" onClick={handleDeleteInfak} disabled={loading}>{loading ? 'Menghapus...' : 'Hapus'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
