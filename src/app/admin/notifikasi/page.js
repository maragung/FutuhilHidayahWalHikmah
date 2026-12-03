'use client';

import { useState, useEffect, useCallback } from 'react';
import { SkeletonList } from '@/components/SkeletonLoader';

const TABEL_LABEL = {
  santri: 'Santri',
  pembayaran_spp: 'Pembayaran SPP',
  pengeluaran: 'Pengeluaran',
  infak_sedekah: 'Infak/Sedekah',
  jurnal_kas: 'Jurnal Kas',
  admins: 'Admin',
  pengaturan: 'Pengaturan',
};

const ICON_TAMBAH = (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
  </svg>
);

const ICON_UBAH = (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
  </svg>
);

const ICON_HAPUS = (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
  </svg>
);

const ICON_AKTIVITAS = (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
  </svg>
);

const AKSI_CONFIG = {
  tambah:   { badge: 'badge badge-success', dot: 'bg-primary-500', tile: 'bg-primary-50 text-primary-600', icon: ICON_TAMBAH, label: 'Tambah' },
  create:   { badge: 'badge badge-success', dot: 'bg-primary-500', tile: 'bg-primary-50 text-primary-600', icon: ICON_TAMBAH, label: 'Tambah' },
  insert:   { badge: 'badge badge-success', dot: 'bg-primary-500', tile: 'bg-primary-50 text-primary-600', icon: ICON_TAMBAH, label: 'Tambah' },
  ubah:     { badge: 'badge badge-info',    dot: 'bg-sky-500',     tile: 'bg-sky-50 text-sky-600',           icon: ICON_UBAH,  label: 'Ubah' },
  update:   { badge: 'badge badge-info',    dot: 'bg-sky-500',     tile: 'bg-sky-50 text-sky-600',           icon: ICON_UBAH,  label: 'Ubah' },
  edit:     { badge: 'badge badge-info',    dot: 'bg-sky-500',     tile: 'bg-sky-50 text-sky-600',           icon: ICON_UBAH,  label: 'Ubah' },
  hapus:    { badge: 'badge badge-danger',  dot: 'bg-rose-500',    tile: 'bg-rose-50 text-rose-600',         icon: ICON_HAPUS, label: 'Hapus' },
  delete:   { badge: 'badge badge-danger',  dot: 'bg-rose-500',    tile: 'bg-rose-50 text-rose-600',         icon: ICON_HAPUS, label: 'Hapus' },
  batal:    { badge: 'badge badge-danger',  dot: 'bg-rose-500',    tile: 'bg-rose-50 text-rose-600',         icon: ICON_HAPUS, label: 'Batalkan' },
  batalkan: { badge: 'badge badge-danger',  dot: 'bg-rose-500',    tile: 'bg-rose-50 text-rose-600',         icon: ICON_HAPUS, label: 'Batalkan' },
};

function getAksiConfig(aksi = '') {
  const key = aksi.toLowerCase().trim();
  for (const [k, v] of Object.entries(AKSI_CONFIG)) {
    if (key.includes(k)) return v;
  }
  return { badge: 'badge badge-neutral', dot: 'bg-slate-400', tile: 'bg-slate-100 text-slate-500', icon: ICON_AKTIVITAS, label: aksi };
}

const HIDDEN_KEYS = ['password', 'pin', 'password_hash'];

function formatValue(v) {
  if (v === null || v === undefined) return <span className="text-slate-400 italic">null</span>;
  if (typeof v === 'object') return <span className="text-slate-600">{JSON.stringify(v)}</span>;
  return String(v);
}

function ObjectTable({ obj, index }) {
  const entries = Object.entries(obj).filter(([k]) => !HIDDEN_KEYS.includes(k.toLowerCase()));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        {index !== undefined && (
          <thead>
            <tr><th colSpan={2} className="text-left pb-1 pt-2 text-xs text-slate-400">#{index + 1}</th></tr>
          </thead>
        )}
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k} className="border-b border-slate-100 last:border-0">
              <td className="py-1 pr-3 font-medium text-slate-600 whitespace-nowrap w-2/5">{k}</td>
              <td className="py-1 text-slate-800 break-all">{formatValue(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DataTable({ data, title }) {
  if (!data) return <p className="text-sm text-slate-400 italic">Tidak ada data</p>;

  let parsed = data;
  if (typeof data === 'string') {
    try { parsed = JSON.parse(data); } catch { return <pre className="text-xs text-slate-600 whitespace-pre-wrap break-all">{data}</pre>; }
  }

  if (parsed === null || parsed === undefined) {
    return <p className="text-sm text-slate-400 italic">Tidak ada data</p>;
  }

  // Array of records
  if (Array.isArray(parsed)) {
    return (
      <div>
        {title && <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">{title}</p>}
        {parsed.length === 0 && <p className="text-sm text-slate-400 italic">Data kosong</p>}
        {parsed.map((item, i) => (
          <div key={i} className={i > 0 ? 'mt-3 pt-3 border-t border-slate-200' : ''}>
            {parsed.length > 1 && <p className="text-xs text-slate-400 mb-1">#{i + 1}</p>}
            {typeof item === 'object' && item !== null
              ? <ObjectTable obj={item} />
              : <p className="text-sm text-slate-800">{String(item)}</p>
            }
          </div>
        ))}
      </div>
    );
  }

  // Plain object
  if (typeof parsed === 'object') {
    return (
      <div>
        {title && <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">{title}</p>}
        <ObjectTable obj={parsed} />
      </div>
    );
  }

  return <pre className="text-xs text-slate-600 whitespace-pre-wrap break-all">{String(parsed)}</pre>;
}

export default function NotifikasiPage() {
  const [items, setItems]           = useState([]);
  const [loading, setLoading]       = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError]           = useState('');
  const [page, setPage]             = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selected, setSelected]     = useState(null);

  const formatDate = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return d.toLocaleString('id-ID', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  };

  const fetchData = useCallback(async (p = 1, append = false) => {
    const token = localStorage.getItem('auth_token');
    if (!token) { setError('Tidak ada sesi login'); setLoading(false); return; }
    try {
      const res  = await fetch(`/api/notifikasi?page=${p}&limit=30`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.pesan || 'Gagal memuat data');
      setItems(prev => append ? [...prev, ...json.data] : json.data);
      setTotalPages(json.pagination.totalPages);
      setPage(json.pagination.page);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => { fetchData(1); }, [fetchData]);

  const handleLoadMore = () => {
    if (page < totalPages && !loadingMore) {
      setLoadingMore(true);
      fetchData(page + 1, true);
    }
  };

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto">
        <SkeletonList count={5} />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      {/* Header */}
      <div className="page-header mb-6">
        <div>
          <h1 className="page-title">Notifikasi</h1>
          <p className="page-subtitle">Riwayat aktivitas yang Anda lakukan</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setLoading(true); setPage(1); fetchData(1); }}
            className="btn-ghost"
            title="Refresh"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-4 mb-4 text-sm">{error}</div>
      )}

      {items.length === 0 && !error ? (
        <div className="card empty-state animate-fade-in">
          <div className="empty-state-icon">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
          </div>
          <p className="text-sm font-medium text-slate-600">Belum ada aktivitas</p>
          <p className="text-xs text-slate-400 mt-1">Riwayat aktivitas yang Anda lakukan akan tampil di sini</p>
        </div>
      ) : (
        <div className="space-y-3 animate-fade-in">
          {items.map((item) => {
            const cfg = getAksiConfig(item.aksi);
            const tabelLabel = TABEL_LABEL[item.tabel] || item.tabel;
            return (
              <button
                key={item.id}
                onClick={() => setSelected(item)}
                className="card card-hover p-4 w-full text-left"
              >
                <div className="flex items-start gap-3">
                  {/* Ikon jenis aktivitas */}
                  <div className={`icon-tile ${cfg.tile}`}>
                    {cfg.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cfg.badge}>
                        {cfg.label}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">{tabelLabel}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5">{formatDate(item.tgl_backup)}</p>
                  </div>
                  <svg className="w-4 h-4 text-slate-300 flex-shrink-0 mt-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </div>
              </button>
            );
          })}

          {/* Load more */}
          {page < totalPages && (
            <button
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="btn-secondary w-full py-3"
            >
              {loadingMore ? (
                <>
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Memuat...
                </>
              ) : 'Muat lebih banyak'}
            </button>
          )}
        </div>
      )}

      {/* Detail Modal */}
      {selected && (
        <div
          className="modal-backdrop"
          onClick={() => setSelected(null)}
        >
          <div
            className="modal-panel max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <div className="flex items-center gap-3">
                <div className={`w-3 h-3 rounded-full ${getAksiConfig(selected.aksi).dot}`} />
                <div>
                  <p className="font-semibold text-slate-900">
                    {getAksiConfig(selected.aksi).label} — {TABEL_LABEL[selected.tabel] || selected.tabel}
                  </p>
                  <p className="text-xs text-slate-400">{formatDate(selected.tgl_backup)}</p>
                </div>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="btn-ghost p-2"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto flex-1 min-h-0 space-y-5">
              {selected.data_sesudah && (
                <div className="bg-primary-50 rounded-xl p-4">
                  <DataTable data={selected.data_sesudah} title="Data Sesudah" />
                </div>
              )}
              {selected.data_sebelum && (
                <div className="bg-rose-50 rounded-xl p-4">
                  <DataTable data={selected.data_sebelum} title="Data Sebelum" />
                </div>
              )}
              {!selected.data_sebelum && !selected.data_sesudah && (
                <p className="text-sm text-slate-400 italic text-center py-4">Tidak ada detail data tersimpan</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
