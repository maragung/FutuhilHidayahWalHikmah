'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { SkeletonTable } from '@/components/SkeletonLoader';

export default function AlumniPage() {
  const [loading, setLoading] = useState(true);
  const [alumniList, setAlumniList] = useState([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [detailSantri, setDetailSantri] = useState(null);
  const [showBatalLulusModal, setShowBatalLulusModal] = useState(false);
  const [selectedSantri, setSelectedSantri] = useState(null);
  const [pin, setPin] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const fetchData = async () => {
    const token = localStorage.getItem('auth_token');
    setLoading(true);
    try {
      const res = await fetch('/api/santri?status=lulus&limit=500', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setAlumniList(data.data);
      }
    } catch {
      setError('Gagal memuat data alumni');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleBatalLulus = async () => {
    if (!pin) { setError('Masukkan PIN'); return; }
    setActionLoading(true);
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch(`/api/santri/${selectedSantri.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status_lulus: false, status_aktif: true, pin }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Status lulus santri berhasil dibatalkan, santri kembali aktif');
        setShowBatalLulusModal(false);
        setShowDetailModal(false);
        setPin('');
        setSelectedSantri(null);
        fetchData();
      } else {
        setError(data.pesan);
      }
    } catch {
      setError('Gagal membatalkan status lulus');
    } finally {
      setActionLoading(false);
    }
  };

  const filteredData = useMemo(() => {
    if (!search) return alumniList;
    const q = search.toLowerCase();
    return alumniList.filter(s =>
      s.nama_lengkap.toLowerCase().includes(q) || s.nik.includes(q)
    );
  }, [alumniList, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 inline-flex items-center gap-2">
            <svg className="w-6 h-6 text-yellow-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
            </svg>
            Alumni / Santri Lulus
          </h1>
          <p className="text-gray-500">Daftar santri yang telah lulus / khatam</p>
        </div>
        <Link href="/admin/santri" className="btn-secondary inline-flex items-center gap-2">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          <span>Kembali ke Data Santri</span>
        </Link>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 flex items-start justify-between gap-2">
          <span className="text-sm">{error}</span>
          <button onClick={() => setError('')} className="text-red-500 shrink-0" aria-label="Tutup">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {success && (
        <div className="p-4 bg-green-50 border border-green-200 rounded-lg text-green-700 flex items-start justify-between gap-2">
          <span className="text-sm">{success}</span>
          <button onClick={() => setSuccess('')} className="text-green-500 shrink-0" aria-label="Tutup">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Search & count */}
      <div className="card">
        <div className="flex flex-col sm:flex-row gap-4 items-center">
          <div className="flex-1">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau NIK alumni..."
              className="input-field"
            />
          </div>
          <span className="text-sm text-gray-500">{filteredData.length} alumni</span>
        </div>
      </div>

      {/* Table */}
      <div className="card p-0 animate-fade-in">
        {loading ? (
          <SkeletonTable rows={6} cols={6} />
        ) : (
          <div className="table-container">
            <table className="w-full">
              <thead>
                <tr className="bg-yellow-50 text-xs text-yellow-800 font-semibold">
                  <th className="px-3 py-3 text-center w-10">#</th>
                  <th className="px-3 py-3 text-left min-w-[160px]">Nama Santri</th>
                  <th className="px-3 py-3 text-center">NIK</th>
                  <th className="px-3 py-3 text-center">Jilid Terakhir</th>
                  <th className="px-3 py-3 text-center">No. Absen</th>
                  <th className="px-3 py-3 text-center">Tgl Lulus</th>
                </tr>
              </thead>
              <tbody>
                {filteredData.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <div className="empty-state">
                        <svg className="w-12 h-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                        </svg>
                        <p className="mt-3 text-sm font-medium text-gray-600">{alumniList.length === 0 ? 'Belum ada santri yang lulus' : 'Tidak ditemukan'}</p>
                        <p className="mt-1 text-xs text-gray-400">{alumniList.length === 0 ? 'Santri yang ditandai lulus akan tampil di sini' : 'Coba ubah kata pencarian'}</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredData.map((santri, index) => (
                    <tr
                      key={santri.id}
                      className="table-row cursor-pointer hover:bg-yellow-50"
                      onClick={() => { setDetailSantri(santri); setShowDetailModal(true); }}
                    >
                      <td className="px-3 py-3 text-center text-sm text-gray-600">{index + 1}</td>
                      <td className="px-3 py-3">
                        <div>
                          <p className="font-medium text-gray-800">{santri.nama_lengkap}</p>
                          <p className="text-xs text-yellow-600 inline-flex items-center gap-1">
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                            </svg>
                            Lulus
                          </p>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center text-sm text-gray-600">{santri.nik}</td>
                      <td className="px-3 py-3 text-center">
                        <span className="badge badge-info">{santri.jilid}</span>
                      </td>
                      <td className="px-3 py-3 text-center text-sm text-gray-600">
                        {santri.no_absen ? `#${santri.no_absen}` : '-'}
                      </td>
                      <td className="px-3 py-3 text-center text-sm text-gray-600">
                        {santri.tgl_lulus
                          ? new Date(santri.tgl_lulus).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
                          : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {showDetailModal && detailSantri && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-lg max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-start">
              <h3 className="text-lg font-bold text-gray-800">Detail Alumni</h3>
              <button onClick={() => setShowDetailModal(false)} className="text-gray-400 hover:text-gray-600" aria-label="Tutup">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-full flex items-center justify-center text-2xl font-bold text-white bg-yellow-500">
                {detailSantri.nama_lengkap.charAt(0)}
              </div>
              <div>
                <p className="font-bold text-gray-800 text-lg">{detailSantri.nama_lengkap}</p>
                <p className="text-sm text-yellow-600 inline-flex items-center gap-1">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  Alumni • {detailSantri.jilid}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              {detailSantri.no_absen && (
                <div className="bg-yellow-50 rounded p-3 col-span-2 flex items-center gap-2">
                  <span className="text-xs text-yellow-600 font-medium">No. Absen</span>
                  <span className="font-bold text-yellow-800 text-lg">#{detailSantri.no_absen}</span>
                </div>
              )}
              <div className="bg-gray-50 rounded p-3">
                <p className="text-xs text-gray-500">NIK</p>
                <p className="font-medium">{detailSantri.nik}</p>
              </div>
              <div className="bg-yellow-50 rounded p-3">
                <p className="text-xs text-gray-500">Status</p>
                <p className="font-medium text-yellow-700 inline-flex items-center gap-1">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  Lulus
                </p>
              </div>
              <div className="bg-gray-50 rounded p-3">
                <p className="text-xs text-gray-500">Tgl Mendaftar</p>
                <p className="font-medium">
                  {new Date(detailSantri.tgl_mendaftar).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
                </p>
              </div>
              <div className="bg-gray-50 rounded p-3">
                <p className="text-xs text-gray-500">Tgl Lulus</p>
                <p className="font-medium">
                  {detailSantri.tgl_lulus
                    ? new Date(detailSantri.tgl_lulus).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })
                    : '-'}
                </p>
              </div>
              {detailSantri.alamat && (
                <div className="bg-gray-50 rounded p-3 col-span-2">
                  <p className="text-xs text-gray-500">Alamat</p>
                  <p className="font-medium">{detailSantri.alamat}</p>
                </div>
              )}
              {detailSantri.nama_wali && (
                <div className="bg-gray-50 rounded p-3 col-span-2">
                  <p className="text-xs text-gray-500">Wali</p>
                  <p className="font-medium">{detailSantri.nama_wali}</p>
                  {detailSantri.no_telp_wali && <p className="text-xs text-gray-500">{detailSantri.no_telp_wali}</p>}
                </div>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-100">
              <button
                onClick={() => {
                  setSelectedSantri(detailSantri);
                  setShowBatalLulusModal(true);
                }}
                className="btn-secondary flex-1 border-orange-400 text-orange-700 hover:bg-orange-50 inline-flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a5 5 0 015 5v1M3 10l4-4M3 10l4 4" />
                </svg>
                Batalkan Lulus
              </button>
              <Link
                href={`/admin/santri/tambah?edit=${detailSantri.id}`}
                className="btn-secondary flex-1 inline-flex items-center justify-center gap-2"
                onClick={() => setShowDetailModal(false)}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
                Edit Data
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Batal Lulus Modal */}
      {showBatalLulusModal && selectedSantri && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md">
            <h3 className="text-lg font-bold text-gray-800 mb-2">Batalkan Status Lulus</h3>
            <p className="text-gray-600 mb-4">
              Batalkan status lulus santri <strong>{selectedSantri.nama_lengkap}</strong>?
              Santri akan kembali aktif dan muncul di halaman Data Santri.
            </p>
            <div className="mb-4">
              <label htmlFor="alumni-pin" className="input-label">PIN</label>
              <input
                id="alumni-pin"
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => { if (e.key === 'Enter' && pin && !actionLoading) handleBatalLulus(); }}
                placeholder="Masukkan PIN Anda (6 digit)"
                className="input-field"
                maxLength={6}
                inputMode="numeric"
                pattern="[0-9]*"
                autoFocus
              />
              <p className="help-text">6 digit angka</p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => { setShowBatalLulusModal(false); setPin(''); setSelectedSantri(null); }}
                className="btn-secondary flex-1"
              >
                Batal
              </button>
              <button
                onClick={handleBatalLulus}
                disabled={actionLoading}
                className="btn-primary flex-1 inline-flex items-center justify-center gap-2"
              >
                {actionLoading ? (
                  <>
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Memproses...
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
