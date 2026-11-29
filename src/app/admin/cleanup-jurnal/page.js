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
      <div>
        <h1 className="text-2xl font-bold text-gray-800">Cleanup Jurnal Penyesuaian</h1>
        <p className="text-gray-500">
          Netralkan jurnal penyesuaian lama yang salah akibat bug edit pengeluaran —
          baris jurnal TIDAK dihapus, dibuat entri REVERSAL lawannya (saldo bersih nol,
          rantai jurnal tetap utuh)
        </p>
      </div>

      {message.text && (
        <div className={`p-4 rounded-lg border ${
          message.type === 'success' 
            ? 'bg-green-50 border-green-200 text-green-700' 
            : 'bg-red-50 border-red-200 text-red-700'
        }`}>
          {message.text}
          <button 
            onClick={() => setMessage({ type: '', text: '' })} 
            className="ml-2 hover:opacity-75"
          >
            ✕
          </button>
        </div>
      )}

      <div className="card">
        <h3 className="font-semibold text-gray-800 mb-4">
          Jurnal Penyesuaian yang Akan Dinetralkan ({preview.length})
        </h3>

        {preview.length === 0 ? (
          <p className="text-gray-500 text-center py-8">
            Tidak ada jurnal penyesuaian yang perlu dinetralkan
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="table-header">
                  <th className="px-4 py-3 text-left">ID</th>
                  <th className="px-4 py-3 text-left">Tanggal</th>
                  <th className="px-4 py-3 text-left">Jenis</th>
                  <th className="px-4 py-3 text-right">Nominal</th>
                  <th className="px-4 py-3 text-left">Kode Referensi</th>
                  <th className="px-4 py-3 text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((item) => (
                  <tr key={item.id} className="table-row">
                    <td className="px-4 py-3 font-mono text-sm">{item.id}</td>
                    <td className="px-4 py-3 text-sm">{formatDate(item.tgl_transaksi)}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded-full text-xs ${
                        item.jenis === 'Masuk' 
                          ? 'bg-green-100 text-green-700' 
                          : 'bg-red-100 text-red-700'
                      }`}>
                        {item.jenis}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-red-600">
                      {formatCurrency(item.nominal)}
                    </td>
                    <td className="px-4 py-3 font-mono text-sm">{item.referensi_kode}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{item.keterangan}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {neutralizedCount > 0 && (
        <p className="text-sm text-gray-500">
          ℹ️ {neutralizedCount} jurnal penyesuaan sudah dinetralkan sebelumnya dan tidak
          ditampilkan lagi di daftar ini.
        </p>
      )}

      {preview.length > 0 && (
        <div className="card bg-yellow-50 border-yellow-200">
          <h3 className="font-semibold text-yellow-800 mb-4">⚠️ Konfirmasi Netralisasi</h3>
          <p className="text-sm text-yellow-700 mb-4">
            Tindakan ini akan menetralkan {preview.length} jurnal penyesuaian lama dengan
            membuat entri REVERSAL berlawanan. Saldo bersih tidak berubah (netto nol), rantai
            saldo berjalan tetap utuh, dan TIDAK ada baris jurnal yang dihapus. Backup database
            tetap disarankan sebelum melanjutkan.
          </p>
          
          <div className="flex items-center gap-4">
            <input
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
              className="btn btn-danger"
            >
              {loading ? 'Memproses...' : 'Netralkan Jurnal'}
            </button>
          </div>
        </div>
      )}

      <div className="card bg-blue-50 border-blue-200">
        <h3 className="font-semibold text-blue-800 mb-2">📝 Catatan</h3>
        <ul className="text-sm text-blue-700 space-y-1 list-disc list-inside">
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
