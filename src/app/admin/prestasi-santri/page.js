'use client';

import { useEffect, useMemo, useState } from 'react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { SkeletonTable } from '@/components/SkeletonLoader';

const createInitialForm = () => ({
  santri_id: '',
  tanggal: new Date().toISOString().split('T')[0],
  jilid: '',
  judul_prestasi: '',
  halaman: '',
  paraf: '',
  keterangan: '',
});

export default function PrestasiSantriPage() {
  const TAHUN_STORAGE_KEY = 'prestasi_santri_selected_tahun';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [santriList, setSantriList] = useState([]);
  const [prestasiList, setPrestasiList] = useState([]);
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [bulan, setBulan] = useState('');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(createInitialForm());
  // Dialog konfirmasi dengan PIN: { mode: 'simpan' | 'hapus', item? }
  const [confirmDialog, setConfirmDialog] = useState(null);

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

  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;

  const fetchData = async () => {
    if (!token) return;

    setLoading(true);
    setError('');

    try {
      const [santriRes, prestasiRes] = await Promise.all([
        fetch('/api/santri?status=aktif&limit=500', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/prestasi-santri?tahun=${tahun}${bulan ? `&bulan=${bulan}` : ''}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const [santriData, prestasiData] = await Promise.all([santriRes.json(), prestasiRes.json()]);

      if (!santriData.success) {
        throw new Error(santriData.pesan || 'Gagal memuat data santri');
      }
      if (!prestasiData.success) {
        throw new Error(prestasiData.pesan || 'Gagal memuat data prestasi');
      }

      setSantriList(santriData.data || []);
      setPrestasiList(prestasiData.data || []);
    } catch (err) {
      setError(err.message || 'Gagal memuat data buku prestasi santri');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    try {
      const adminData = JSON.parse(localStorage.getItem('admin_data') || 'null');
      setCurrentUser(adminData);
      setForm(createInitialForm());
    } catch {
      setCurrentUser(null);
      setForm(createInitialForm());
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [tahun, bulan]);

  const filteredPrestasi = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prestasiList.filter((item) => {
      if (!q) return true;

      const kandidat = [
        item.santri?.nama_lengkap,
        item.santri?.jilid,
        item.judul_prestasi,
        item.halaman,
        item.ust_nama,
        item.paraf,
        item.keterangan,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return kandidat.includes(q);
    });
  }, [prestasiList, search]);

  const yearOptions = useMemo(() => {
    const now = new Date().getFullYear();
    return Array.from({ length: 6 }, (_, i) => now - i);
  }, []);

  const getSantriById = (id) => santriList.find((item) => String(item.id) === String(id));

  const resetForm = () => {
    setEditingId(null);
    setForm(createInitialForm());
  };

  const updateForm = (key, value) => {
    if (key === 'santri_id') {
      const santri = getSantriById(value);
      setForm((prev) => ({
        ...prev,
        santri_id: value,
        jilid: santri?.jilid || prev.jilid,
      }));
      return;
    }

    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleEdit = (item) => {
    setEditingId(item.id);
    setForm({
      santri_id: String(item.santri_id || item.santri?.id || ''),
      tanggal: item.tanggal || new Date().toISOString().split('T')[0],
      jilid: item.jilid || item.santri?.jilid || '',
      judul_prestasi: item.judul_prestasi || '',
      halaman: item.halaman || '',
      paraf: item.paraf || item.ust_nama || currentUser?.nama_lengkap || '',
      keterangan: item.keterangan || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Hapus kini lewat modal konfirmasi ber-PIN (komponen ConfirmDialog)
  const handleDelete = (item) => {
    setConfirmDialog({ mode: 'hapus', item });
  };

  const hapusPrestasi = async (item, pin) => {
    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const res = await fetch(`/api/prestasi-santri/${item.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.pesan || 'Gagal menghapus prestasi');

      setSuccess(data.pesan || 'Catatan prestasi berhasil dihapus');
      if (editingId === item.id) resetForm();
      await fetchData();
    } catch (err) {
      setError(err.message || 'Gagal menghapus prestasi');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    try {
      if (!form.santri_id || !form.tanggal) {
        throw new Error('Nama santri dan tanggal wajib diisi');
      }
      if (!form.judul_prestasi.trim() && !form.halaman.trim()) {
        throw new Error('Isi minimal Surat Pendek & Doa Harian atau Halaman Buku Prestasi Jilid');
      }
    } catch (err) {
      setError(err.message);
      return;
    }

    // Perubahan (PUT) wajib verifikasi PIN pelaku via modal konfirmasi
    if (editingId) {
      setConfirmDialog({ mode: 'simpan' });
      return;
    }

    await simpanPrestasi();
  };

  const simpanPrestasi = async (pin) => {
    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const payload = {
        ...form,
        judul_prestasi: form.judul_prestasi.trim(),
        halaman: form.halaman.trim(),
      };
      if (pin) payload.pin = pin;

      const isEditing = Boolean(editingId);
      const res = await fetch(isEditing ? `/api/prestasi-santri/${editingId}` : '/api/prestasi-santri', {
        method: isEditing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!data.success) throw new Error(data.pesan || 'Gagal menyimpan prestasi');

      setSuccess(data.pesan || 'Catatan prestasi berhasil disimpan');
      resetForm();
      await fetchData();
    } catch (err) {
      setError(err.message || 'Gagal menyimpan prestasi');
    } finally {
      setSaving(false);
    }
  };

  // Konfirmasi dialog (hapus / simpan perubahan) dengan PIN pelaku
  const handleDialogConfirm = async (pin) => {
    if (confirmDialog?.mode === 'hapus') {
      await hapusPrestasi(confirmDialog.item, pin);
    } else {
      await simpanPrestasi(pin);
    }
    setConfirmDialog(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Buku Prestasi Santri</h1>
          <p className="text-gray-500">Catat Surat Pendek &amp; Doa Harian atau Halaman Buku Prestasi Jilid santri dalam satu form.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <select value={tahun} onChange={(e) => setTahun(parseInt(e.target.value, 10))} className="input-field w-32">
            {yearOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={bulan} onChange={(e) => setBulan(e.target.value)} className="input-field w-40">
            <option value="">Semua Bulan</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={String(i + 1).padStart(2, '0')}>
                {new Date(2024, i, 1).toLocaleDateString('id-ID', { month: 'long' })}
              </option>
            ))}
          </select>
          <button onClick={fetchData} className="btn-secondary inline-flex items-center gap-2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Muat Ulang
          </button>
        </div>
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

      <div className="grid grid-cols-1 xl:grid-cols-[420px,1fr] gap-6">
        <div className="card space-y-4 h-fit animate-fade-in">
          <div className="border-b border-gray-100 pb-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-800">
                  {editingId ? 'Edit Buku Prestasi Santri' : 'Tambah Buku Prestasi Santri'}
                </h2>
                <p className="text-xs text-gray-500">Ust terisi otomatis dari akun login: <strong>{currentUser?.nama_lengkap || '-'}</strong></p>
              </div>
              {editingId && (
                <button onClick={resetForm} type="button" className="text-sm text-red-600 hover:text-red-700">Batal Edit</button>
              )}
            </div>

            <form className="space-y-3" onSubmit={handleSubmit}>
              <div>
                <label htmlFor="prestasi-santri-id" className="input-label">Nama Santri <span className="text-red-500">*</span></label>
                <select id="prestasi-santri-id" value={form.santri_id} onChange={(e) => updateForm('santri_id', e.target.value)} className="input-field" required>
                  <option value="">Pilih santri</option>
                  {santriList.map((item) => (
                    <option key={item.id} value={item.id}>{item.no_absen ? `${item.no_absen}. ` : ''}{item.nama_lengkap} ({item.jilid || '-'})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prestasi-jilid" className="input-label">Jilid</label>
                  <input id="prestasi-jilid" value={form.jilid} onChange={(e) => updateForm('jilid', e.target.value)} className="input-field" placeholder="Jilid" />
                </div>
                <div>
                  <label htmlFor="prestasi-tanggal" className="input-label">Tanggal <span className="text-red-500">*</span></label>
                  <input id="prestasi-tanggal" type="date" value={form.tanggal} onChange={(e) => updateForm('tanggal', e.target.value)} className="input-field" required />
                </div>
              </div>
              <div>
                <label htmlFor="prestasi-judul" className="input-label">Surat Pendek / Doa Harian</label>
                <input id="prestasi-judul" value={form.judul_prestasi} onChange={(e) => updateForm('judul_prestasi', e.target.value)} className="input-field" placeholder="Contoh: An-Nas / Doa sebelum belajar" />
                <p className="help-text">Wajib diisi jika kolom Halaman kosong</p>
              </div>
              <div>
                <label htmlFor="prestasi-halaman" className="input-label">Halaman Buku Prestasi Jilid</label>
                <input id="prestasi-halaman" value={form.halaman} onChange={(e) => updateForm('halaman', e.target.value)} className="input-field" placeholder="Contoh: 12-13" />
                <p className="help-text">Wajib diisi jika kolom Surat Pendek / Doa Harian kosong</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prestasi-ust" className="input-label">Ust</label>
                  <input id="prestasi-ust" value={currentUser?.nama_lengkap || ''} className="input-field bg-gray-50 text-gray-500" disabled />
                </div>
                <div>
                  <label htmlFor="prestasi-paraf" className="input-label">Paraf</label>
                  <input id="prestasi-paraf" value={form.paraf} onChange={(e) => updateForm('paraf', e.target.value)} className="input-field" placeholder="Paraf / nama singkat ust" />
                </div>
              </div>
              <div>
                <label htmlFor="prestasi-keterangan" className="input-label">Keterangan</label>
                <textarea id="prestasi-keterangan" value={form.keterangan} onChange={(e) => updateForm('keterangan', e.target.value)} className="input-field" rows={3} placeholder="Catatan tambahan" />
              </div>
              <button type="submit" disabled={saving} className="btn-primary w-full inline-flex items-center justify-center gap-2">
                {saving ? (
                  <>
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Menyimpan...
                  </>
                ) : editingId ? 'Simpan Perubahan' : 'Tambah Catatan'}
              </button>
            </form>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card">
            <div className="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-gray-800">Daftar Buku Prestasi Santri</h2>
                <p className="text-sm text-gray-500">{filteredPrestasi.length} catatan ditemukan</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari santri, jilid, ust, surat/doa, halaman, atau catatan"
                  className="input-field min-w-[280px]"
                />
              </div>
            </div>
          </div>

          <div className="card p-0 overflow-hidden animate-fade-in">
            {loading ? (
              <SkeletonTable rows={6} cols={9} />
            ) : filteredPrestasi.length === 0 ? (
              <div className="empty-state">
                <svg className="w-12 h-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.247m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.247" />
                </svg>
                <p className="mt-3 text-sm font-medium text-gray-600">Belum ada catatan prestasi untuk filter ini</p>
                <p className="mt-1 text-xs text-gray-400">Gunakan form Tambah Buku Prestasi Santri untuk mencatat</p>
              </div>
            ) : (
              <div className="table-container">
                <table className="w-full min-w-[1180px]">
                  <thead>
                    <tr className="bg-green-50 text-xs text-green-800 font-semibold">
                      <th className="px-3 py-3 text-left">Nama Santri</th>
                      <th className="px-3 py-3 text-left">Tanggal</th>
                      <th className="px-3 py-3 text-left">Jilid</th>
                      <th className="px-3 py-3 text-left">Surat Pendek &amp; Doa Harian</th>
                      <th className="px-3 py-3 text-left">Halaman Buku Prestasi Jilid</th>
                      <th className="px-3 py-3 text-left">Ust</th>
                      <th className="px-3 py-3 text-left">Paraf</th>
                      <th className="px-3 py-3 text-left">Keterangan</th>
                      <th className="px-3 py-3 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPrestasi.map((item) => (
                      <tr key={item.id} className="table-row">
                        <td className="table-cell">
                          <div className="font-medium text-gray-800">{item.santri?.nama_lengkap || '-'}</div>
                          <div className="text-xs text-gray-500">No. Absen: {item.santri?.no_absen ?? '-'}</div>
                        </td>
                        <td className="table-cell">{item.tanggal ? new Date(item.tanggal).toLocaleDateString('id-ID') : '-'}</td>
                        <td className="table-cell">{item.jilid || item.santri?.jilid || '-'}</td>
                        <td className="table-cell">{item.judul_prestasi || '-'}</td>
                        <td className="table-cell">{item.halaman || '-'}</td>
                        <td className="table-cell">{item.ust_nama || '-'}</td>
                        <td className="table-cell">{item.paraf || '-'}</td>
                        <td className="table-cell">{item.keterangan || '-'}</td>
                        <td className="px-3 py-3 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <button onClick={() => handleEdit(item)} className="text-blue-600 hover:text-blue-700 text-sm font-medium">Edit</button>
                            <button onClick={() => handleDelete(item)} className="text-red-600 hover:text-red-700 text-sm font-medium">Hapus</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dialog konfirmasi hapus / simpan perubahan dengan verifikasi PIN */}
      <ConfirmDialog
        open={Boolean(confirmDialog)}
        onClose={() => setConfirmDialog(null)}
        onConfirm={handleDialogConfirm}
        title={confirmDialog?.mode === 'hapus' ? 'Hapus Catatan Prestasi' : 'Simpan Perubahan Prestasi'}
        message={
          confirmDialog?.mode === 'hapus'
            ? `Hapus catatan prestasi untuk ${confirmDialog.item?.santri?.nama_lengkap || 'santri ini'}? Tindakan ini tidak dapat dibatalkan.`
            : `Simpan perubahan catatan prestasi untuk ${getSantriById(form.santri_id)?.nama_lengkap || 'santri ini'}?`
        }
        confirmText={confirmDialog?.mode === 'hapus' ? 'Ya, Hapus' : 'Ya, Simpan'}
        cancelText="Batal"
        variant={confirmDialog?.mode === 'hapus' ? 'danger' : 'info'}
        requirePin
        loading={saving}
      />
    </div>
  );
}
