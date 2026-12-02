'use client';

import { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';
import { SkeletonList } from '@/components/SkeletonLoader';

export default function SaranPage() {
  const [loading, setLoading] = useState(true);
  const [saranList, setSaranList] = useState([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterKategori, setFilterKategori] = useState('');
  const [selectedSaran, setSelectedSaran] = useState(null);
  const [tanggapan, setTanggapan] = useState('');
  const [submitLoading, setSubmitLoading] = useState(false);
  const [pinModal, setPinModal] = useState({ show: false, action: null, id: null });
  const [pinInput, setPinInput] = useState('');

  useEffect(() => {
    fetchSaran();
  }, [filterStatus, filterKategori]);

  const fetchSaran = async () => {
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    
    try {
      let url = '/api/saran?limit=100';
      if (filterStatus) url += `&status=${filterStatus}`;
      if (filterKategori) url += `&kategori=${filterKategori}`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      const data = await res.json();
      if (data.success) {
        setSaranList(data.data);
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal memuat data saran');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenDetail = (saran) => {
    setSelectedSaran(saran);
    setTanggapan(saran.tanggapan || '');
    
    // Mark as read if not already
    if (saran.status === 'Belum Dibaca') {
      updateStatus(saran.id, 'Sudah Dibaca');
    }
  };

  const updateStatus = async (id, newStatus) => {
    const token = localStorage.getItem('auth_token');
    
    try {
      await fetch(`/api/saran/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: newStatus }),
      });
      
      fetchSaran();
    } catch (err) {
      console.error('Error updating status:', err);
    }
  };

  const handleSubmitTanggapan = async (pin) => {
    if (!selectedSaran || !tanggapan.trim()) return;

    setSubmitLoading(true);
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch(`/api/saran/${selectedSaran.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tanggapan: tanggapan.trim(),
          status: 'Ditindaklanjuti',
          pin,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSelectedSaran(null);
        setTanggapan('');
        setSuccess('Tanggapan berhasil disimpan');
        fetchSaran();
      } else {
        setError(data.pesan || 'Gagal menyimpan tanggapan');
      }
    } catch (err) {
      setError('Gagal menyimpan tanggapan');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleDelete = async (id, pin) => {
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch(`/api/saran/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pin }),
      });

      const data = await res.json();
      if (data.success) {
        setSuccess('Saran berhasil dihapus');
        fetchSaran();
        if (selectedSaran?.id === id) {
          setSelectedSaran(null);
        }
      } else {
        setError(data.pesan || 'Gagal menghapus saran');
      }
    } catch (err) {
      setError('Gagal menghapus saran');
    }
  };

  const openPinModal = (action, id) => {
    setPinInput('');
    setPinModal({ show: true, action, id });
  };

  const handlePinConfirm = async () => {
    if (!pinInput.trim()) return;
    const { action, id: targetId } = pinModal;
    setPinModal({ show: false, action: null, id: null });
    
    if (action === 'tanggapan') {
      await handleSubmitTanggapan(pinInput);
    } else if (action === 'delete') {
      await handleDelete(targetId, pinInput);
    }
    setPinInput('');
  };

  const getKategoriColor = (kategori) => {
    const colors = {
      'Saran': 'badge-info',
      'Kritik': 'badge-warning',
      'Pertanyaan': 'bg-purple-100 text-purple-800 ring-purple-600/15',
      'Lainnya': 'badge-neutral',
    };
    return colors[kategori] || colors['Lainnya'];
  };

  const getStatusColor = (status) => {
    const colors = {
      'Belum Dibaca': 'badge-danger',
      'Sudah Dibaca': 'badge-warning',
      'Ditindaklanjuti': 'badge-success',
    };
    return colors[status] || colors['Belum Dibaca'];
  };

  const belumDibaca = saranList.filter(s => s.status === 'Belum Dibaca').length;

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Kotak Saran & Masukan</h1>
          <p className="page-subtitle">Kelola saran dan masukan dari masyarakat</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {belumDibaca > 0 && (
            <div className="bg-rose-500 text-white px-4 py-2 rounded-full font-semibold animate-pulse flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {belumDibaca} Saran Baru
            </div>
          )}
        </div>
      </div>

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

      {/* Filters */}
      <div className="card animate-fade-in">
        <div className="flex flex-wrap gap-4">
          <div>
            <label className="input-label">Filter Status</label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="input-field"
            >
              <option value="">Semua Status</option>
              <option value="Belum Dibaca">Belum Dibaca</option>
              <option value="Sudah Dibaca">Sudah Dibaca</option>
              <option value="Ditindaklanjuti">Ditindaklanjuti</option>
            </select>
          </div>

          <div>
            <label className="input-label">Filter Kategori</label>
            <select
              value={filterKategori}
              onChange={(e) => setFilterKategori(e.target.value)}
              className="input-field"
            >
              <option value="">Semua Kategori</option>
              <option value="Saran">Saran</option>
              <option value="Kritik">Kritik</option>
              <option value="Pertanyaan">Pertanyaan</option>
              <option value="Lainnya">Lainnya</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              onClick={() => {
                setFilterStatus('');
                setFilterKategori('');
              }}
              className="btn-secondary"
            >
              Reset Filter
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* List Saran */}
        <div className="space-y-3 animate-fade-in">
          {loading ? (
            <SkeletonList count={5} />
          ) : saranList.length === 0 ? (
            <div className="card empty-state animate-fade-in">
              <div className="empty-state-icon">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
                </svg>
              </div>
              <p className="text-sm font-medium text-slate-600">Belum ada saran masuk</p>
              <p className="text-xs text-slate-400 mt-1">Saran dan masukan dari masyarakat akan muncul di sini</p>
            </div>
          ) : (
            saranList.map(saran => (
              <div
                key={saran.id}
                onClick={() => handleOpenDetail(saran)}
                className={`card p-4 cursor-pointer transition-all hover:shadow-lg border-2 ${
                  selectedSaran?.id === saran.id
                    ? 'border-primary-500 bg-primary-50'
                    : saran.status === 'Belum Dibaca'
                    ? 'border-rose-200 bg-rose-50'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex justify-between items-start mb-2">
                  <div className="flex-1">
                    <h3 className="font-semibold text-slate-900">{saran.nama_pengirim}</h3>
                    <p className="text-xs text-slate-400">
                      {format(new Date(saran.created_at), 'dd MMM yyyy, HH:mm', { locale: id })}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <span className={`badge ${getKategoriColor(saran.kategori)}`}>
                      {saran.kategori}
                    </span>
                  </div>
                </div>

                <p className="text-sm text-slate-600 line-clamp-2 mb-2">
                  {saran.isi_saran}
                </p>

                <div className="flex justify-between items-center">
                  <span className="inline-flex items-center gap-2">
                    {saran.status === 'Belum Dibaca' && (
                      <span className="w-2 h-2 rounded-full bg-primary-500"></span>
                    )}
                    <span className={`badge ${getStatusColor(saran.status)}`}>
                      {saran.status}
                    </span>
                  </span>
                  {saran.email_pengirim && (
                    <span className="text-xs text-slate-500 flex items-center gap-1">
                      <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                      </svg>
                      {saran.email_pengirim}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Detail Saran */}
        <div className="sticky top-6">
          {selectedSaran ? (
            <div className="card animate-fade-in">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{selectedSaran.nama_pengirim}</h3>
                  <p className="text-sm text-slate-500">
                    {format(new Date(selectedSaran.created_at), 'dd MMMM yyyy, HH:mm', { locale: id })}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedSaran(null)}
                  className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
                  aria-label="Tutup detail"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="space-y-3 mb-4">
                <div className="flex gap-2">
                  <span className={`badge ${getKategoriColor(selectedSaran.kategori)}`}>
                    {selectedSaran.kategori}
                  </span>
                  <span className={`badge ${getStatusColor(selectedSaran.status)}`}>
                    {selectedSaran.status}
                  </span>
                </div>

                {selectedSaran.email_pengirim && (
                  <p className="text-sm text-slate-600">
                    <span className="font-medium">Email:</span> {selectedSaran.email_pengirim}
                  </p>
                )}
                {selectedSaran.no_telp_pengirim && (
                  <p className="text-sm text-slate-600">
                    <span className="font-medium">No. Telp:</span> {selectedSaran.no_telp_pengirim}
                  </p>
                )}
              </div>

              <div className="bg-slate-50 p-4 rounded-lg mb-4">
                <p className="text-sm font-medium text-slate-700 mb-2">Isi Saran:</p>
                <p className="text-slate-800 whitespace-pre-wrap">{selectedSaran.isi_saran}</p>
              </div>

              {selectedSaran.tanggapan && (
                <div className="bg-primary-50 p-4 rounded-lg mb-4 border-l-4 border-primary-500">
                  <p className="text-sm font-medium text-primary-800 mb-2">
                    Tanggapan {selectedSaran.admin && `oleh ${selectedSaran.admin.nama_lengkap}`}:
                  </p>
                  <p className="text-slate-800 whitespace-pre-wrap">{selectedSaran.tanggapan}</p>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="input-label mb-2" htmlFor="tanggapan-saran">
                    Tulis Tanggapan:
                  </label>
                  <textarea
                    id="tanggapan-saran"
                    value={tanggapan}
                    onChange={(e) => setTanggapan(e.target.value)}
                    placeholder="Tulis tanggapan untuk saran ini..."
                    rows="4"
                    className="input-field resize-none"
                  ></textarea>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      if (!tanggapan.trim()) return;
                      openPinModal('tanggapan', selectedSaran.id);
                    }}
                    disabled={!tanggapan.trim() || submitLoading}
                    className="btn-primary flex-1 inline-flex items-center justify-center gap-2"
                  >
                    {submitLoading ? (
                      <>
                        <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        Menyimpan...
                      </>
                    ) : (
                      <>
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                        </svg>
                        Simpan Tanggapan
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => openPinModal('delete', selectedSaran.id)}
                    className="btn-danger"
                    title="Hapus saran"
                    aria-label="Hapus saran"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>

                <div className="flex gap-2">
                  {selectedSaran.status !== 'Sudah Dibaca' && (
                    <button
                      onClick={() => updateStatus(selectedSaran.id, 'Sudah Dibaca')}
                      className="btn-secondary text-xs flex-1"
                    >
                      Tandai Sudah Dibaca
                    </button>
                  )}
                  {selectedSaran.status !== 'Ditindaklanjuti' && (
                    <button
                      onClick={() => updateStatus(selectedSaran.id, 'Ditindaklanjuti')}
                      className="btn-secondary text-xs flex-1"
                    >
                      Tandai Ditindaklanjuti
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="card empty-state py-16">
              <div className="empty-state-icon">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                </svg>
              </div>
              <p className="text-sm font-medium text-slate-600">Pilih saran untuk melihat detail</p>
              <p className="text-xs text-slate-400 mt-1">Detail saran dan form tanggapan akan tampil di sini</p>
            </div>
          )}
        </div>
      </div>

      {/* PIN Confirmation Modal */}
      {pinModal.show && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 className="text-lg font-bold text-slate-900 mb-2">
              {pinModal.action === 'delete' ? 'Konfirmasi Hapus' : 'Konfirmasi PIN'}
            </h3>
            <p className="text-sm text-slate-600 mb-4">
              {pinModal.action === 'delete'
                ? 'Masukkan PIN untuk menghapus saran ini.'
                : 'Masukkan PIN untuk menyimpan tanggapan.'}
            </p>
            <label className="input-label" htmlFor="pin-saran">PIN Anda untuk konfirmasi</label>
            <input
              id="pin-saran"
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(e) => e.key === 'Enter' && handlePinConfirm()}
              placeholder="Masukkan PIN Anda (6 digit)"
              className="input-field mb-4"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={() => { setPinModal({ show: false, action: null, id: null }); setPinInput(''); }}
                className="btn-secondary flex-1"
              >
                Batal
              </button>
              <button
                onClick={handlePinConfirm}
                disabled={!pinInput.trim()}
                className={`flex-1 ${pinModal.action === 'delete' ? 'btn-danger' : 'btn-primary'}`}
              >
                {pinModal.action === 'delete' ? 'Hapus' : 'Konfirmasi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
