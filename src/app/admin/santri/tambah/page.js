'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { SkeletonForm } from '@/components/SkeletonLoader';

const JILID_OPTIONS = ['Pra TK','Jilid 1','Jilid 2','Jilid 3','Jilid 4','Jilid 5','Jilid 6','Gharib','Tajwid','Al-Quran'];
const JENIS_KELAMIN_OPTIONS = ['Laki-laki', 'Perempuan'];

function SantriForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit');
  const isEdit = Boolean(editId);

  const [fetching, setFetching] = useState(isEdit);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [pin, setPin] = useState('');
  const [currentUser, setCurrentUser] = useState(null);

  const [formData, setFormData] = useState({
    no_absen: '',
    nik: '',
    nama_lengkap: '',
    jenis_kelamin: '',
    jilid: 'Jilid 1',
    alamat: '',
    nama_wali: '',
    no_telp_wali: '',
    email_wali: '',
    tgl_mendaftar: new Date().toISOString().split('T')[0],
    is_subsidi: false,
  });

  useEffect(() => {
    try {
      setCurrentUser(JSON.parse(localStorage.getItem('admin_data') || 'null'));
    } catch {}
  }, []);

  useEffect(() => {
    if (!isEdit) return;
    const token = localStorage.getItem('auth_token');
    fetch(`/api/santri/${editId}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          const s = data.data;
          setFormData({
            no_absen: s.no_absen ?? '',
            nik: s.nik || '',
            nama_lengkap: s.nama_lengkap || '',
            jenis_kelamin: s.jenis_kelamin || '',
            jilid: s.jilid || 'Jilid 1',
            alamat: s.alamat || '',
            nama_wali: s.nama_wali || '',
            no_telp_wali: s.no_telp_wali || '',
            email_wali: s.email_wali || '',
            tgl_mendaftar: s.tgl_mendaftar || new Date().toISOString().split('T')[0],
            is_subsidi: Boolean(s.is_subsidi),
          });
        } else {
          setError('Gagal memuat data santri');
        }
      })
      .catch(() => setError('Gagal memuat data santri'))
      .finally(() => setFetching(false));
  }, [editId, isEdit]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    setError('');
    const isPengajarEditOnly = currentUser?.jabatan === 'Pengajar' && isEdit;

    if (currentUser?.jabatan === 'Pengajar' && !isEdit) {
      setError('Pengajar tidak memiliki akses untuk menambah santri baru');
      return;
    }

    if (isPengajarEditOnly) {
      if (!formData.jilid) {
        setError('Jilid wajib dipilih');
        return;
      }
      setShowPinModal(true);
      setPin('');
      return;
    }

    if (!isEdit && (!formData.nik || formData.nik.length !== 16)) {
      setError('NIK harus 16 digit');
      return;
    }
    if (!formData.nama_lengkap.trim()) {
      setError('Nama lengkap harus diisi');
      return;
    }
    if (!formData.jenis_kelamin) {
      setError('Jenis kelamin wajib dipilih');
      return;
    }
    setShowPinModal(true);
    setPin('');
  };

  const handleSubmit = async () => {
    if (!pin) { setError('PIN wajib diisi'); return; }
    setLoading(true);
    setError('');
    const token = localStorage.getItem('auth_token');
    const isPengajarEditOnly = currentUser?.jabatan === 'Pengajar' && isEdit;
    try {
      const res = await fetch(isEdit ? `/api/santri/${editId}` : '/api/santri', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(isPengajarEditOnly ? { jilid: formData.jilid, pin } : { ...formData, pin }),
      });
      const data = await res.json();
      if (data.success) {
        router.push(`/admin/santri?success=${encodeURIComponent(isEdit ? 'Data santri berhasil diperbarui' : 'Santri berhasil didaftarkan')}`);
      } else {
        setError(data.pesan || 'Gagal menyimpan data santri');
        setShowPinModal(false);
      }
    } catch {
      setError('Terjadi kesalahan, silakan coba lagi');
    } finally {
      setLoading(false);
    }
  };

  if (fetching) {
    return (
      <div className="space-y-6">
        <SkeletonForm fields={10} />
      </div>
    );
  }

  if (currentUser?.jabatan === 'Pengajar' && !isEdit) {
    return (
      <div className="space-y-6">
        <div className="page-header">
          <div className="flex items-center gap-3">
            <Link href="/admin/santri" className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
              <svg className="w-5 h-5 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Link>
            <div>
              <h1 className="page-title">Akses Terbatas</h1>
              <p className="page-subtitle">Pengajar hanya dapat mengubah jilid santri yang sudah terdaftar.</p>
            </div>
          </div>
        </div>
        <div className="card max-w-xl">
          <p className="text-sm text-slate-600">Silakan buka data santri, lalu pilih santri yang ingin diperbarui jilidnya.</p>
        </div>
      </div>
    );
  }

  const isPengajarEditOnly = currentUser?.jabatan === 'Pengajar' && isEdit;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="page-header">
        <div className="flex items-center gap-3">
          <Link href="/admin/santri" className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
            <svg className="w-5 h-5 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </Link>
          <div>
            <h1 className="page-title">{isEdit ? 'Edit Data Santri' : 'Pendaftaran Santri Baru'}</h1>
            <p className="page-subtitle">{isEdit ? 'Perbarui data santri yang sudah terdaftar' : 'Isi data lengkap untuk mendaftarkan santri baru'}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm flex items-start gap-2">
          <svg className="w-4 h-4 mt-0.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {error}
        </div>
      )}

      {isPengajarEditOnly && (
        <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg text-sky-700 text-sm">
          Mode Pengajar: hanya kolom <strong>Jilid / Kelas</strong> yang dapat diubah.
        </div>
      )}

      <div className="card max-w-2xl animate-fade-in">
        <form onSubmit={handleFormSubmit} className="space-y-5">

          {/* === Identitas Santri === */}
          <div>
            <p className="text-sm font-semibold text-slate-900 mb-3">Identitas Santri</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="no_absen" className="input-label">No. Absen</label>
                <input
                  id="no_absen"
                  type="number"
                  name="no_absen"
                  value={formData.no_absen}
                  onChange={handleChange}
                  className="input-field"
                  placeholder="mis. 12"
                  min={1}
                  max={999}
                  disabled={isPengajarEditOnly}
                />
              </div>
              <div>
                <label htmlFor="nik" className="input-label">
                  NIK <span className="text-rose-500">*</span>
                  {isEdit && <span className="ml-1 text-xs text-slate-400">(tidak dapat diubah)</span>}
                </label>
                <input
                  id="nik"
                  type="text"
                  name="nik"
                  value={formData.nik}
                  onChange={handleChange}
                  className={`input-field ${isEdit ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                  placeholder="16 digit NIK"
                  maxLength={16}
                  pattern="[0-9]{16}"
                  disabled={isEdit || isPengajarEditOnly}
                  required={!isEdit}
                />
                {!isEdit && <p className="help-text">NIK harus 16 digit angka</p>}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="nama_lengkap" className="input-label">
              Nama Lengkap <span className="text-rose-500">*</span>
            </label>
            <input
              id="nama_lengkap"
              type="text"
              name="nama_lengkap"
              value={formData.nama_lengkap}
              onChange={handleChange}
              className="input-field"
              placeholder="Nama lengkap santri"
              required
              disabled={isPengajarEditOnly}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="jenis_kelamin" className="input-label">
                Jenis Kelamin <span className="text-rose-500">*</span>
              </label>
              <select id="jenis_kelamin" name="jenis_kelamin" value={formData.jenis_kelamin} onChange={handleChange} className="input-field" required disabled={isPengajarEditOnly}>
                <option value="">Pilih jenis kelamin</option>
                {JENIS_KELAMIN_OPTIONS.map(jk => <option key={jk} value={jk}>{jk}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="jilid" className="input-label">Jilid / Kelas</label>
              <select id="jilid" name="jilid" value={formData.jilid} onChange={handleChange} className="input-field">
                {JILID_OPTIONS.map(j => <option key={j} value={j}>{j}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="tgl_mendaftar" className="input-label">Tanggal Mendaftar</label>
              <input id="tgl_mendaftar" type="date" name="tgl_mendaftar" value={formData.tgl_mendaftar} onChange={handleChange} className="input-field" disabled={isPengajarEditOnly} />
            </div>
          </div>

          <div>
            <label htmlFor="alamat" className="input-label">Alamat</label>
            <textarea id="alamat" name="alamat" value={formData.alamat} onChange={handleChange} className="input-field" rows={2} placeholder="Alamat lengkap santri" disabled={isPengajarEditOnly} />
          </div>

          {/* === Data Wali === */}
          <div>
            <p className="text-sm font-semibold text-slate-900 mb-3 pt-2 border-t border-slate-100">Data Wali</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="nama_wali" className="input-label">Nama Wali</label>
                <input id="nama_wali" type="text" name="nama_wali" value={formData.nama_wali} onChange={handleChange} className="input-field" placeholder="Nama orang tua / wali" disabled={isPengajarEditOnly} />
              </div>
              <div>
                <label htmlFor="no_telp_wali" className="input-label">No. Telepon Wali</label>
                <input id="no_telp_wali" type="tel" name="no_telp_wali" value={formData.no_telp_wali} onChange={handleChange} className="input-field" placeholder="08xxxxxxxxxx" disabled={isPengajarEditOnly} />
              </div>
            </div>
            <div className="mt-4">
              <label htmlFor="email_wali" className="input-label">Email Wali <span className="text-xs text-slate-400">(opsional)</span></label>
              <input id="email_wali" type="email" name="email_wali" value={formData.email_wali} onChange={handleChange} className="input-field" placeholder="email.wali@contoh.com" disabled={isPengajarEditOnly} />
            </div>
          </div>

          {/* === Status Subsidi === */}
          <div>
            <p className="text-sm font-semibold text-slate-900 mb-3 pt-2 border-t border-slate-100">Status Subsidi</p>
            <label className={`inline-flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all w-full ${formData.is_subsidi ? 'bg-sky-50 border-sky-300' : 'bg-slate-50 border-slate-200 hover:border-slate-300'}`}>
              <input type="checkbox" name="is_subsidi" checked={!!formData.is_subsidi} onChange={handleChange} className="checkbox-payment" disabled={isPengajarEditOnly} />
              <div>
                <p className={`inline-flex items-center gap-1.5 text-sm font-semibold ${formData.is_subsidi ? 'text-sky-800' : 'text-slate-700'}`}>
                  {formData.is_subsidi ? (
                    <>
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M4 4h16v16H4z" /></svg>
                      Santri Subsidi (SPP Subsidi)
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M4 4h16v16H4z" /></svg>
                      Santri Non Subsidi
                    </>
                  )}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{formData.is_subsidi ? 'Mendapat tarif SPP bersubsidi' : 'Centang untuk mengaktifkan subsidi SPP'}</p>
              </div>
            </label>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <Link href="/admin/santri" className="btn-secondary flex-1 text-center">Batal</Link>
            <button type="submit" className="btn-primary flex-1 inline-flex items-center justify-center gap-2">
              {isPengajarEditOnly ? (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.247m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.247" />
                  </svg>
                  Simpan Jilid
                </>
              ) : isEdit ? (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                  </svg>
                  Simpan Perubahan
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  Daftarkan Santri
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* PIN Modal */}
      {showPinModal && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-sm">
            <h3 className="text-lg font-semibold text-slate-900 mb-1">Verifikasi PIN</h3>
            <p className="text-sm text-slate-500 mb-4">
              {isEdit ? 'Masukkan PIN untuk menyimpan perubahan data santri.' : 'Masukkan PIN untuk mendaftarkan santri baru.'}
            </p>
            <div className="mb-4">
              <label htmlFor="santri-pin" className="input-label">PIN</label>
              <input
                id="santri-pin"
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => { if (e.key === 'Enter' && pin && !loading) handleSubmit(); }}
                placeholder="Masukkan PIN Anda (6 digit)"
                className="input-field"
                maxLength={6}
                inputMode="numeric"
                pattern="[0-9]*"
                autoFocus
              />
              <p className="help-text">6 digit angka</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setShowPinModal(false); setPin(''); }} className="btn-secondary flex-1">Batal</button>
              <button
                onClick={handleSubmit}
                disabled={loading || !pin}
                className="btn-primary flex-1 flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Menyimpan...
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

export default function TambahSantriPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center h-64">
        <svg className="animate-spin h-10 w-10 text-primary-600" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
        </svg>
      </div>
    }>
      <SantriForm />
    </Suspense>
  );
}
