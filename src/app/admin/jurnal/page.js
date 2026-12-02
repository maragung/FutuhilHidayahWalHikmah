'use client';

import { useState, useEffect } from 'react';
import { createIdempotencyKey } from '@/lib/client-idempotency';
import { SkeletonTable } from '@/components/SkeletonLoader';

export default function JurnalPage() {
  const [currentUser, setCurrentUser] = useState(null);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [loading, setLoading] = useState(false);
  const [jurnalList, setJurnalList] = useState([]);
  const [saldoAwal, setSaldoAwal] = useState(null);
  const [error, setError] = useState('');
  const [pagination, setPagination] = useState({ total: 0, halaman: 1, totalHalaman: 1 });
  const [filter, setFilter] = useState({
    jenis: '',
    bulan: '',
    tahun: new Date().getFullYear(),
  });
  const [tahunMulai, setTahunMulai] = useState(new Date().getFullYear());

  // Saldo awal pembukuan (opening balance)
  const [saldoAwalPembukuan, setSaldoAwalPembukuan] = useState(null);
  const [showSaldoAwalModal, setShowSaldoAwalModal] = useState(false);
  const [saldoAwalForm, setSaldoAwalForm] = useState({ nominal: '', tgl: '', keterangan: '' });
  const [saldoAwalPin, setSaldoAwalPin] = useState('');
  const [saldoAwalSaving, setSaldoAwalSaving] = useState(false);
  const [saldoAwalError, setSaldoAwalError] = useState('');

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0
    }).format(amount || 0);
  };

  const formatDateTime = (date) => {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(date));
  };

  const formatTanggal = (date) => {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(new Date(date));
  };

  const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
                    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  const isKoreksiSPP = (jurnal) => jurnal?.is_koreksi_spp === true;

  useEffect(() => {
    try {
      const userData = localStorage.getItem('admin_data');
      if (userData) {
        setCurrentUser(JSON.parse(userData));
      }
    } catch {
      setCurrentUser(null);
    } finally {
      setCheckingAccess(false);
    }
  }, []);

  useEffect(() => {
    if (checkingAccess || currentUser?.jabatan !== 'Developer') return;
    fetchJurnal();
  }, [pagination.halaman, filter, checkingAccess, currentUser?.jabatan]);

  useEffect(() => {
    if (checkingAccess || currentUser?.jabatan !== 'Developer') return;
    fetchSaldoAwal();
  }, [checkingAccess, currentUser?.jabatan]);

  useEffect(() => {
    if (checkingAccess || currentUser?.jabatan !== 'Developer') return;
    const fetchSettings = async () => {
      const token = localStorage.getItem('auth_token');
      try {
        const res = await fetch('/api/pengaturan', {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success) {
          const startYear = parseInt(data.data.tahun_mulai_pembukuan || new Date().getFullYear());
          setTahunMulai(startYear);
          if (filter.tahun < startYear) {
            setFilter((prev) => ({ ...prev, tahun: startYear }));
          }
        }
      } catch {}
    };
    fetchSettings();
  }, [checkingAccess, currentUser?.jabatan]);

  const getYearOptions = () => {
    const currentYear = new Date().getFullYear();
    const years = [];
    for (let y = currentYear; y >= tahunMulai; y--) years.push(y);
    return years;
  };

  const fetchJurnal = async () => {
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    
    try {
      let url = `/api/jurnal?page=${pagination.halaman}&limit=20&tahun=${filter.tahun}`;
      if (filter.jenis) url += `&jenis=${filter.jenis}`;
      if (filter.bulan) url += `&bulan=${filter.bulan}`;
      
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setJurnalList(data.data);
        setPagination(data.pagination);
        setSaldoAwal(data.saldo_awal_periode ?? null);
      }
    } catch (err) {
      setError('Gagal memuat data jurnal kas');
    } finally {
      setLoading(false);
    }
  };

  // Ambil kondisi saldo awal pembukuan (ada/tidak, nominal aktif, riwayat)
  const fetchSaldoAwal = async () => {
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch('/api/saldo-awal', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setSaldoAwalPembukuan(data.data);
      }
    } catch {}
  };

  const bukaModalSaldoAwal = () => {
    setSaldoAwalError('');
    setSaldoAwalPin('');
    setSaldoAwalForm({
      nominal: saldoAwalPembukuan?.ada ? String(saldoAwalPembukuan.nominal_aktif) : '',
      tgl: saldoAwalPembukuan?.tgl
        ? new Date(saldoAwalPembukuan.tgl).toISOString().split('T')[0]
        : new Date().toISOString().split('T')[0],
      keterangan: saldoAwalPembukuan?.keterangan || ''
    });
    setShowSaldoAwalModal(true);
  };

  const tutupModalSaldoAwal = () => {
    setShowSaldoAwalModal(false);
    setSaldoAwalPin('');
    setSaldoAwalError('');
  };

  // POST bila belum ada entri saldo awal, PUT bila sudah ada
  const submitSaldoAwal = async (e) => {
    e.preventDefault();
    setSaldoAwalError('');
    setSaldoAwalSaving(true);
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch('/api/saldo-awal', {
        method: saldoAwalPembukuan?.ada ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-idempotency-key': createIdempotencyKey('saldo-awal')
        },
        body: JSON.stringify({
          nominal: parseInt(saldoAwalForm.nominal, 10),
          tgl: saldoAwalForm.tgl,
          keterangan: saldoAwalForm.keterangan || null,
          pin: saldoAwalPin
        })
      });
      const data = await res.json();
      if (data.success) {
        setShowSaldoAwalModal(false);
        setSaldoAwalPin('');
        fetchSaldoAwal();
        fetchJurnal();
      } else {
        setSaldoAwalError(data.pesan || 'Gagal menyimpan saldo awal pembukuan');
      }
    } catch {
      setSaldoAwalError('Gagal menyimpan saldo awal pembukuan');
    } finally {
      setSaldoAwalSaving(false);
    }
  };

  if (checkingAccess) {
    return (
      <div className="flex items-center justify-center h-64">
        <svg className="animate-spin h-10 w-10 text-green-600" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
        </svg>
      </div>
    );
  }

  if (!currentUser || currentUser.jabatan !== 'Developer') {
    return (
      <div className="text-center py-12">
        <svg className="w-16 h-16 text-gray-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
        <h2 className="text-xl font-semibold text-gray-700">Akses Terbatas</h2>
        <p className="text-gray-500 mt-2">Halaman Jurnal Kas hanya dapat diakses oleh Developer</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">Jurnal Kas</h1>
        <p className="text-gray-500">Catatan seluruh transaksi keuangan</p>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
          {error}
        </div>
      )}

      {/* Saldo Awal Pembukuan */}
      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
              <svg className="w-5 h-5 text-green-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 10h16M4 10l1.5-4.5A2 2 0 017.4 4h9.2a2 2 0 011.9 1.5L20 10M4 10v8a2 2 0 002 2h12a2 2 0 002-2v-8M8 14h.01M16 14h.01" />
              </svg>
            </div>
            <div>
              <h3 className="font-semibold text-gray-800">Saldo Awal Pembukuan</h3>
              {saldoAwalPembukuan === null ? (
                <p className="text-sm text-gray-400 mt-1">Memuat data saldo awal...</p>
              ) : saldoAwalPembukuan.ada ? (
                <>
                  <p className="text-2xl font-bold text-gray-800 mt-1">{formatCurrency(saldoAwalPembukuan.nominal_aktif)}</p>
                  <p className="text-sm text-gray-500">per tanggal {saldoAwalPembukuan.tgl ? formatTanggal(saldoAwalPembukuan.tgl) : '-'}</p>
                  {saldoAwalPembukuan.keterangan && (
                    <p className="text-sm text-gray-600 mt-1">{saldoAwalPembukuan.keterangan}</p>
                  )}
                  {saldoAwalPembukuan.riwayat?.length > 1 && (
                    <span className="inline-flex items-center mt-2 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800" title="Riwayat perubahan tetap tercatat sebagai entri jurnal (ORIGINAL + REVERSAL)">
                      {saldoAwalPembukuan.riwayat.length} entri riwayat
                    </span>
                  )}
                </>
              ) : (
                <p className="text-sm text-gray-600 mt-1 max-w-xl">
                  TPQ yang sudah berdiri lama dapat membuka pembukuan dari saldo kas awal pada tanggal tertentu — tanpa harus memasukkan seluruh riwayat transaksi.
                </p>
              )}
            </div>
          </div>
          {saldoAwalPembukuan !== null && (
            <div className="flex-shrink-0">
              {saldoAwalPembukuan.ada ? (
                <button
                  type="button"
                  onClick={bukaModalSaldoAwal}
                  className="btn btn-secondary inline-flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  Ubah Saldo Awal
                </button>
              ) : (
                <button
                  type="button"
                  onClick={bukaModalSaldoAwal}
                  className="btn btn-primary inline-flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V12m0 0v6m0-6h6m-6 0H6" />
                  </svg>
                  Atur Saldo Awal
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Filter */}
      <div className="card">
        <h3 className="font-semibold text-gray-800 mb-3">Filter Data</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="input-label">Tahun</label>
            <select
              value={filter.tahun}
              onChange={(e) => setFilter({ ...filter, tahun: parseInt(e.target.value) })}
              className="input-field"
            >
              {getYearOptions().map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
          
          <div>
            <label className="input-label">Bulan</label>
            <select
              value={filter.bulan}
              onChange={(e) => setFilter({ ...filter, bulan: e.target.value })}
              className="input-field"
            >
              <option value="">Semua Bulan</option>
              {namaBulan.map((bulan, idx) => (
                <option key={idx} value={idx + 1}>{bulan}</option>
              ))}
            </select>
          </div>
          
          <div>
            <label className="input-label">Jenis Transaksi</label>
            <select
              value={filter.jenis}
              onChange={(e) => setFilter({ ...filter, jenis: e.target.value })}
              className="input-field"
            >
              <option value="">Semua Jenis</option>
              <option value="Masuk">Masuk</option>
              <option value="Keluar">Keluar</option>
            </select>
          </div>
          
          <div className="flex items-end gap-2">
            <button
              onClick={() => setFilter({ jenis: '', bulan: '', tahun: new Date().getFullYear() })}
              className="btn btn-secondary flex-1"
            >
              Reset Filter
            </button>
            <button
              type="button"
              onClick={fetchJurnal}
              aria-label="Muat ulang"
              title="Muat ulang"
              className="btn btn-secondary inline-flex items-center justify-center flex-shrink-0 px-3"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Tabel Jurnal */}
      <div className="card animate-fade-in">
        <div className="mb-4">
          <h3 className="font-semibold text-gray-800">Transaksi Jurnal Kas</h3>
          {saldoAwal !== null && (
            <p className="text-sm text-gray-500 mb-4">Saldo Awal Periode: <span className="font-semibold text-gray-800">{formatCurrency(saldoAwal)}</span></p>
          )}
        </div>
        
        {loading ? (
          <SkeletonTable rows={8} cols={8} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="table-header">
                    <th className="px-4 py-3 text-left">Tanggal Transaksi</th>
                    <th className="px-4 py-3 text-center">Jenis</th>
                    <th className="px-4 py-3 text-left">Sumber Transaksi</th>
                    <th className="px-4 py-3 text-left">Keterangan</th>
                    <th className="px-4 py-3 text-right">Masuk</th>
                    <th className="px-4 py-3 text-right">Keluar</th>
                    <th className="px-4 py-3 text-right">Saldo</th>
                    <th className="px-4 py-3 text-left">Admin</th>
                  </tr>
                </thead>
                <tbody>
                  {jurnalList.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="py-10">
                        <div className="empty-state">
                          <svg className="w-12 h-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m5.231 13.481L15 17.25m-4.5-15H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9zm3.75 11.625a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm1.5 3.75L21 21" />
                          </svg>
                          <p className="mt-3 text-sm font-medium text-gray-600">Belum ada data jurnal kas</p>
                          <p className="mt-1 text-xs text-gray-400">Coba ubah filter tahun atau bulan</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    jurnalList.map((jurnal) => (
                      <tr key={jurnal.id} className="table-row">
                        <td className="px-4 py-3 text-sm whitespace-nowrap">
                          {formatDateTime(jurnal.tgl_transaksi)}
                          {jurnal.is_backdate && (
                            <span className="ml-1 inline-block px-1.5 py-0.5 rounded text-[10px] bg-amber-100 text-amber-800" title={`Dicatat: ${formatDateTime(jurnal.tanggal_aksi)}`}>Backdate</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {isKoreksiSPP(jurnal) ? (
                            <span className="px-2 py-1 rounded-full text-xs bg-amber-100 text-amber-800">
                              Koreksi SPP
                            </span>
                          ) : jurnal.jenis === 'Masuk' ? (
                            <span className="px-2 py-1 rounded-full text-xs bg-green-100 text-green-700">
                              Masuk
                            </span>
                          ) : (
                            <span className="px-2 py-1 rounded-full text-xs bg-red-100 text-red-700">
                              Keluar
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          {jurnal.referensi_kode}
                        </td>
                        <td className="px-4 py-3 text-sm max-w-xs truncate">
                          <div className="flex items-center gap-2">
                            <span>{jurnal.keterangan}</span>
                            {isKoreksiSPP(jurnal) && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-100 text-amber-800">
                                Non-operasional
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-green-600">
                          {jurnal.jenis === 'Masuk' ? formatCurrency(jurnal.nominal) : '-'}
                        </td>
                        <td className={`px-4 py-3 text-right font-semibold ${isKoreksiSPP(jurnal) ? 'text-amber-700' : 'text-red-600'}`}>
                          {jurnal.jenis === 'Keluar' ? formatCurrency(jurnal.nominal) : '-'}
                        </td>
                        <td className={`px-4 py-3 text-right font-bold ${(jurnal.saldo_ekonomi ?? jurnal.saldo_berjalan) >= 0 ? 'text-gray-800' : 'text-red-600'}`}>
                          {formatCurrency(jurnal.saldo_ekonomi ?? jurnal.saldo_berjalan)}
                        </td>
                        <td className="px-4 py-3 text-sm">
                          {jurnal.admin?.nama_lengkap || '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {pagination.totalHalaman > 1 && (
              <div className="flex justify-center items-center gap-3 mt-4">
                <button
                  onClick={() => setPagination({ ...pagination, halaman: pagination.halaman - 1 })}
                  disabled={pagination.halaman === 1}
                  className="inline-flex items-center gap-1.5 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                  </svg>
                  Sebelumnya
                </button>
                <span className="px-2 py-1 text-sm text-gray-600">
                  Halaman <span className="mx-1 inline-flex items-center px-2.5 py-0.5 rounded-lg bg-green-600 text-white font-semibold">{pagination.halaman}</span> dari {pagination.totalHalaman}
                </span>
                <button
                  onClick={() => setPagination({ ...pagination, halaman: pagination.halaman + 1 })}
                  disabled={pagination.halaman === pagination.totalHalaman}
                  className="inline-flex items-center gap-1.5 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Selanjutnya
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal Saldo Awal Pembukuan */}
      {showSaldoAwalModal && (
        <div className="modal-backdrop fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="modal-panel bg-white rounded-lg p-6 max-w-md w-full">
            <h3 className="text-lg font-semibold text-gray-800 mb-1">
              {saldoAwalPembukuan?.ada ? 'Ubah Saldo Awal Pembukuan' : 'Atur Saldo Awal Pembukuan'}
            </h3>
            <p className="text-xs text-gray-500 mb-4">
              Saldo awal dicatat sebagai entri jurnal kas masuk bertanggal tersebut — laporan periode setelahnya otomatis benar.
            </p>
            {saldoAwalError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {saldoAwalError}
              </div>
            )}
            <form onSubmit={submitSaldoAwal} className="space-y-3">
              <div>
                <label className="input-label" htmlFor="saldo-awal-nominal">Nominal <span className="text-red-500">*</span></label>
                <input
                  id="saldo-awal-nominal"
                  type="number"
                  min={0}
                  step={1}
                  className="input-field"
                  value={saldoAwalForm.nominal}
                  onChange={(e) => setSaldoAwalForm({ ...saldoAwalForm, nominal: e.target.value })}
                  placeholder="1500000"
                  required
                  autoFocus
                />
                <p className="help-text">rupiah bulat, contoh 1500000 — saat ini: {formatCurrency(parseFloat(saldoAwalForm.nominal) || 0)}</p>
              </div>
              <div>
                <label className="input-label" htmlFor="saldo-awal-tgl">Tanggal <span className="text-red-500">*</span></label>
                <input
                  id="saldo-awal-tgl"
                  type="date"
                  className="input-field"
                  value={saldoAwalForm.tgl}
                  onChange={(e) => setSaldoAwalForm({ ...saldoAwalForm, tgl: e.target.value })}
                  required
                />
                <p className="help-text">boleh tanggal lampau — saldo masuk ke periode laporan tanggal tersebut</p>
              </div>
              <div>
                <label className="input-label" htmlFor="saldo-awal-keterangan">Keterangan (opsional)</label>
                <input
                  id="saldo-awal-keterangan"
                  type="text"
                  maxLength={255}
                  className="input-field"
                  value={saldoAwalForm.keterangan}
                  onChange={(e) => setSaldoAwalForm({ ...saldoAwalForm, keterangan: e.target.value })}
                  placeholder="mis. Kas tunai per 1 Januari 2024"
                />
              </div>
              <div>
                <label className="input-label" htmlFor="saldo-awal-pin">PIN <span className="text-red-500">*</span></label>
                <input
                  id="saldo-awal-pin"
                  type="password"
                  className="input-field"
                  value={saldoAwalPin}
                  onChange={(e) => setSaldoAwalPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Masukkan PIN Anda (6 digit)"
                  maxLength={6}
                  inputMode="numeric"
                  pattern="[0-9]*"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={tutupModalSaldoAwal}
                  className="btn btn-secondary flex-1"
                  disabled={saldoAwalSaving}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn btn-primary flex-1 inline-flex items-center justify-center gap-2"
                  disabled={saldoAwalSaving}
                >
                  {saldoAwalSaving ? (
                    <>
                      <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Menyimpan...
                    </>
                  ) : (
                    saldoAwalPembukuan?.ada ? 'Simpan Perubahan' : 'Atur Saldo Awal'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
