'use client';

import { useState, useEffect } from 'react';

export default function DanaPage() {
  const TAHUN_STORAGE_KEY = 'dana_selected_tahun';
  const [loading, setLoading] = useState(true);
  const [dana, setDana] = useState(null);
  const [error, setError] = useState('');
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [tahunMulai, setTahunMulai] = useState(new Date().getFullYear());

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0
    }).format(amount || 0);
  };

  const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 
                    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  useEffect(() => {
    try {
      const savedYear = parseInt(localStorage.getItem(TAHUN_STORAGE_KEY) || '', 10);
      if (Number.isInteger(savedYear) && savedYear >= 2000 && savedYear <= 2100) {
        setTahun(savedYear);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(TAHUN_STORAGE_KEY, String(tahun));
    } catch {}
  }, [tahun]);

  useEffect(() => {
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
          setTahun((prev) => (prev < startYear ? startYear : prev));
        }
      } catch {}
    };
    fetchSettings();
  }, []);

  useEffect(() => {
    fetchDana();
  }, [tahun]);

  const yearOptions = () => {
    const currentYear = new Date().getFullYear();
    const years = [];
    for (let y = currentYear; y >= tahunMulai; y--) years.push(y);
    return years;
  };

  const fetchDana = async () => {
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    
    try {
      const res = await fetch(`/api/dana?tahun=${tahun}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setDana(data.data);
      } else {
        setError(data.pesan);
      }
    } catch (err) {
      setError('Gagal memuat data dana');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <svg className="animate-spin h-10 w-10 text-primary-600" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
        </svg>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Keuangan TPQ</h1>
          <p className="page-subtitle">Ringkasan keuangan dan saldo kas</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={tahun}
            onChange={(e) => setTahun(parseInt(e.target.value))}
            className="input-field w-40"
          >
            {yearOptions().map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-rose-700">
          {error}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card card-hover">
          <div className="flex items-center gap-4">
            <div className="icon-tile bg-primary-50 text-primary-600">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="stat-label">Saldo Kas Saat Ini</p>
              <p className={`stat-value ${dana?.saldo_akhir >= 0 ? 'text-primary-600' : 'text-rose-600'}`}>
                {formatCurrency(dana?.saldo_akhir)}
              </p>
              <p className="text-xs text-primary-600 mt-1">Update: {new Date().toLocaleDateString('id-ID')}</p>
            </div>
          </div>
        </div>

        <div className="card card-hover">
          <div className="flex items-center gap-4">
            <div className="icon-tile bg-sky-50 text-sky-600">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 11l5-5m0 0l5 5m-5-5v12" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="stat-label">Total Pemasukan {tahun}</p>
              <p className="stat-value text-primary-600">
                {formatCurrency(dana?.total_pemasukan_tahun)}
              </p>
              <p className="text-xs text-sky-600 mt-1">
                SPP: {formatCurrency(dana?.total_spp_tahun || 0)}
              </p>
              <p className="text-xs text-sky-600">
                Infak: {formatCurrency(dana?.total_infak_tahun || 0)}
              </p>
            </div>
          </div>
        </div>

        <div className="card card-hover">
          <div className="flex items-center gap-4">
            <div className="icon-tile bg-rose-50 text-rose-600">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 13l-5 5m0 0l-5-5m5 5V6" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="stat-label">Total Pengeluaran {tahun}</p>
              <p className="stat-value text-rose-600">
                {formatCurrency(dana?.total_pengeluaran_tahun)}
              </p>
              <p className="text-xs text-rose-600 mt-1">
                {dana?.jumlah_pengeluaran || 0} transaksi
              </p>
            </div>
          </div>
        </div>

        <div className="card card-hover">
          <div className="flex items-center gap-4">
            <div className="icon-tile bg-amber-50 text-amber-600">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="stat-label">Surplus/Defisit {tahun}</p>
              <p className={`stat-value ${(dana?.total_pemasukan_tahun - dana?.total_pengeluaran_tahun) >= 0 ? 'text-primary-600' : 'text-rose-600'}`}>
                {formatCurrency(dana?.total_pemasukan_tahun - dana?.total_pengeluaran_tahun)}
              </p>
              <div className="mt-1.5">
                <span className={`badge ${(dana?.total_pemasukan_tahun - dana?.total_pengeluaran_tahun) >= 0 ? 'badge-success' : 'badge-danger'}`}>
                  {(dana?.total_pemasukan_tahun - dana?.total_pengeluaran_tahun) >= 0 ? 'Surplus' : 'Defisit'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Ringkasan Bulanan */}
      {dana?.ringkasan_bulanan && (
        <div className="card">
          <h3 className="text-lg font-semibold text-slate-900 mb-4">
            Ringkasan Keuangan Per Bulan Tahun {tahun}
          </h3>
          <div className="table-container">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-header table-cell text-left">Bulan</th>
                  <th className="table-header table-cell text-right">SPP</th>
                  <th className="table-header table-cell text-right">Infak</th>
                  <th className="table-header table-cell text-right">Total Masuk</th>
                  <th className="table-header table-cell text-right">Pengeluaran</th>
                  <th className="table-header table-cell text-right">Saldo Bersih</th>
                </tr>
              </thead>
              <tbody>
                {dana.ringkasan_bulanan.map((bulan, idx) => {
                  const totalMasuk = bulan.pemasukan_jurnal ?? ((bulan.spp || 0) + (bulan.infak || 0));
                  const totalKeluar = bulan.pengeluaran_jurnal ?? (bulan.pengeluaran || 0);
                  const saldoBersih = totalMasuk - totalKeluar;
                  
                  return (
                    <tr key={idx} className="table-row">
                      <td className="table-cell font-medium">{namaBulan[bulan.bulan - 1]}</td>
                      <td className="table-cell text-right text-primary-600">
                        {formatCurrency(bulan.spp)}
                      </td>
                      <td className="table-cell text-right text-sky-600">
                        {formatCurrency(bulan.infak)}
                      </td>
                      <td className="table-cell text-right font-semibold text-primary-600">
                        {formatCurrency(totalMasuk)}
                      </td>
                      <td className="table-cell text-right text-rose-600">
                        {formatCurrency(totalKeluar)}
                      </td>
                      <td className={`table-cell text-right font-semibold ${saldoBersih >= 0 ? 'text-primary-600' : 'text-rose-600'}`}>
                        {formatCurrency(saldoBersih)}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-slate-100 font-bold">
                  <td className="table-cell">TOTAL</td>
                  <td className="table-cell text-right text-primary-600">
                    {formatCurrency(dana.total_spp_tahun)}
                  </td>
                  <td className="table-cell text-right text-sky-600">
                    {formatCurrency(dana.total_infak_tahun)}
                  </td>
                  <td className="table-cell text-right text-primary-600">
                    {formatCurrency(dana.total_pemasukan_tahun)}
                  </td>
                  <td className="table-cell text-right text-rose-600">
                    {formatCurrency(dana.total_pengeluaran_tahun)}
                  </td>
                  <td className={`table-cell text-right ${(dana.total_pemasukan_tahun - dana.total_pengeluaran_tahun) >= 0 ? 'text-primary-600' : 'text-rose-600'}`}>
                    {formatCurrency(dana.total_pemasukan_tahun - dana.total_pengeluaran_tahun)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Info Backup */}
      {dana?.backup_terakhir && (
        <div className="card bg-slate-50">
          <div className="flex items-center gap-3">
            <svg className="w-5 h-5 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <div>
              <p className="text-sm font-medium text-slate-700">Backup Terakhir</p>
              <p className="text-xs text-slate-500">
                {new Date(dana.backup_terakhir).toLocaleString('id-ID')}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
