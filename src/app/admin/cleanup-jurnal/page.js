'use client';

import { useState, useEffect } from 'react';

export default function CleanupJurnalPage() {
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState([]);
  const [neutralizedCount, setNeutralizedCount] = useState(0);
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });

  const fetchPreview = async () => {
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch('/api/cleanup/jurnal-pengeluaran', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setPreview(data.preview || []);
        setNeutralizedCount(Number(data.neutralized_count || 0));
      } else {
        setMessage({ type: 'error', text: data.pesan });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Gagal memuat preview' });
    }
  };

  useEffect(() => {
    fetchPreview();
  }, []);

  const handleCleanup = async () => {
    if (!pin) {
      setMessage({ type: 'error', text: 'PIN wajib diisi' });
      return;
    }

    setLoading(true);
    setMessage({ type: '', text: '' });
    const token = localStorage.getItem('auth_token');

    try {
      const res = await fetch('/api/cleanup/jurnal-pengeluaran', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ pin })
      });

      const data = await res.json();
      if (data.success) {
        const catatanSkip = data.skipped_count > 0
          ? ` (${data.skipped_count} sudah dinetralkan sebelumnya)`
          : '';
        setMessage({
          type: 'success',
          text: `Berhasil menetralkan ${data.reversal_count} jurnal penyesuaian via entri REVERSAL — saldo bersih nol, tanpa menghapus baris${catatanSkip}`
        });
        setPin('');
        fetchPreview();
      } else {
        setMessage({ type: 'error', text: data.pesan });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Gagal menetralkan jurnal' });
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (date) => {
    if (!date) return '-';
    return new Date(date).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0
    }).format(amount || 0);
  };

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Cleanup Jurnal Penyesuaian</h1>
          <p className="page-subtitle">
            Netralkan jurnal penyesuaian lama yang salah akibat bug edit pengeluaran —
            baris jurnal TIDAK dihapus, dibuat entri REVERSAL lawannya (saldo bersih nol,
            rantai jurnal tetap utuh)
          </p>
        </div>
      </div>

      {message.text && (
        <div className={`p-4 rounded-lg border flex items-start justify-between gap-2 ${
          message.type === 'success' 
            ? 'bg-primary-50 border-primary-200 text-primary-700' 
            : 'bg-rose-50 border-rose-200 text-rose-700'
        }`}>
          <span>{message.text}</span>
          <button 
            onClick={() => setMessage({ type: '', text: '' })} 
            className="hover:opacity-75 flex-shrink-0"
            aria-label="Tutup"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <div className="card animate-fade-in">
        <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-4">
          Jurnal Penyesuaian yang Akan Dinetralkan ({preview.length})
        </h3>

        {preview.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-sm font-medium text-slate-600">Tidak ada jurnal penyesuaian yang perlu dinetralkan</p>
            <p className="text-xs text-slate-400 mt-1">Semua jurnal penyesuaian sudah bersih</p>
          </div>
        ) : (
          <div>
            <div className="mb-4 p-3 bg-sky-50 border border-sky-200 rounded-lg text-sm text-sky-700 flex items-start gap-2">
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>
                Pratinjau (dry-run) — {preview.length} jurnal penyesuaian akan dinetralkan.
                Belum ada perubahan yang dilakukan pada tahap ini.
              </span>
            </div>
            <div className="table-container">
            <table className="w-full">
              <thead>
                <tr className="table-header">
                  <th className="table-cell text-left">ID</th>
                  <th className="table-cell text-left">Tanggal</th>
                  <th className="table-cell text-left">Jenis</th>
                  <th className="table-cell text-right">Nominal</th>
                  <th className="table-cell text-left">Kode Referensi</th>
                  <th className="table-cell text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((item) => (
                  <tr key={item.id} className="table-row">
                    <td className="table-cell font-mono">{item.id}</td>
                    <td className="table-cell">{formatDate(item.tgl_transaksi)}</td>
                    <td className="table-cell">
                      <span className={`badge ${
                        item.jenis === 'Masuk' 
                          ? 'badge-success' 
                          : 'badge-danger'
                      }`}>
                        {item.jenis}
                      </span>
                    </td>
                    <td className="table-cell text-right font-semibold text-rose-600">
                      {formatCurrency(item.nominal)}
                    </td>
                    <td className="table-cell font-mono">{item.referensi_kode}</td>
                    <td className="table-cell">{item.keterangan}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </div>

      {neutralizedCount > 0 && (
        <div className="flex items-start gap-2 text-sm text-slate-600 bg-sky-50 border border-sky-200 rounded-lg p-3">
          <svg className="w-5 h-5 text-sky-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>
            {neutralizedCount} jurnal penyesuaan sudah dinetralkan sebelumnya dan tidak
            ditampilkan lagi di daftar ini.
          </span>
        </div>
      )}

      {preview.length > 0 && (
        <div className="card bg-rose-50 border-rose-200 animate-fade-in">
          <h3 className="font-semibold text-rose-800 mb-4 flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            Konfirmasi Netralisasi
          </h3>
          <p className="text-sm text-rose-700 mb-4">
            Tindakan ini akan menetralkan {preview.length} jurnal penyesuaian lama dengan
            membuat entri REVERSAL berlawanan. Saldo bersih tidak berubah (netto nol), rantai
            saldo berjalan tetap utuh, dan TIDAK ada baris jurnal yang dihapus. Backup database
            tetap disarankan sebelum melanjutkan.
          </p>

          <div>
            <label className="input-label" htmlFor="pin-cleanup">PIN Anda untuk konfirmasi</label>
            <div className="flex items-center gap-4">
              <input
                id="pin-cleanup"
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Masukkan PIN untuk konfirmasi (6 digit)"
                className="input-field flex-1"
                maxLength={6}
                inputMode="numeric"
                pattern="[0-9]*"
              />
              <button
                onClick={handleCleanup}
                disabled={loading || !pin}
                className="btn-danger inline-flex items-center gap-2 whitespace-nowrap"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Memproses...
                  </>
                ) : 'Netralkan Jurnal'}
              </button>
            </div>
            <p className="help-text">Aksi ini tidak dapat dibatalkan — backup database terlebih dahulu bila ragu.</p>
          </div>
        </div>
      )}

      <div className="card bg-sky-50 border-sky-200 animate-fade-in">
        <h3 className="font-semibold text-sky-800 mb-2 flex items-center gap-2">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          Catatan
        </h3>
        <ul className="text-sm text-sky-700 space-y-1 list-disc list-inside">
          <li>Akses diatur lewat izin modul <strong>Cleanup Jurnal</strong> pada matriks Kelola Akses, bukan khusus jabatan tertentu</li>
          <li>Baris jurnal TIDAK dihapus — dibuat entri REVERSAL lawannya sehingga saldo bersih nol dan rantai saldo berjalan tetap utuh</li>
          <li>Setelah netralisasi, refresh halaman <code className="bg-white px-2 py-0.5 rounded">/admin/dana</code></li>
          <li>Untuk data pengeluaran yang keliru, gunakan fitur edit pengeluaran — kini edit mencatat penyesuaian (ADJUSTMENT) yang benar melalui ledger</li>
          <li>Backup database terlebih dahulu untuk keamanan</li>
        </ul>
      </div>
    </div>
  );
}
