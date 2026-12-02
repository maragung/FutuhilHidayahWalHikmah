'use client';

import { useState, useEffect, useMemo } from 'react';
import { SkeletonTable } from '@/components/SkeletonLoader';
import ConfirmDialog from '@/components/ConfirmDialog';

// Pilihan status absensi + gaya tombol (konsisten tema hijau aplikasi)
const OPSI_STATUS = [
  {
    nilai: 'hadir',
    label: 'Hadir',
    ikon: 'M5 13l4 4L19 7',
    aktif: 'bg-green-600 border-green-600 text-white',
    nonAktif: 'bg-white border-gray-300 text-green-700 hover:border-green-500',
  },
  {
    nilai: 'sakit',
    label: 'Sakit',
    ikon: 'M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z',
    aktif: 'bg-yellow-500 border-yellow-500 text-white',
    nonAktif: 'bg-white border-gray-300 text-yellow-600 hover:border-yellow-500',
  },
  {
    nilai: 'izin',
    label: 'Izin',
    ikon: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    aktif: 'bg-blue-600 border-blue-600 text-white',
    nonAktif: 'bg-white border-gray-300 text-blue-700 hover:border-blue-500',
  },
  {
    nilai: 'alpha',
    label: 'Alpha',
    ikon: 'M6 18L18 6M6 6l12 12',
    aktif: 'bg-red-600 border-red-600 text-white',
    nonAktif: 'bg-white border-gray-300 text-red-700 hover:border-red-500',
  },
];

// Tanggal hari ini (YYYY-MM-DD) menurut zona waktu Asia/Jakarta
function tanggalHariIniJakarta() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export default function AbsensiPage() {
  const [tanggal, setTanggal] = useState(() => tanggalHariIniJakarta());
  const [santriList, setSantriList] = useState([]);   // daftar santri aktif
  const [statusMap, setStatusMap] = useState({});     // { [santri_id]: 'hadir'|'sakit'|'izin'|'alpha' }
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [cariNama, setCariNama] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  // Tanggal terpilih dalam format panjang bahasa Indonesia
  const tanggalTampil = useMemo(() => {
    if (!tanggal) return '-';
    return new Date(`${tanggal}T00:00:00`).toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [tanggal]);

  // Muat daftar santri aktif + absensi yang sudah tersimpan pada tanggal terpilih
  const muatData = async (tgl) => {
    const tanggalAktif = tgl || tanggal;
    if (!tanggalAktif) return;
    setLoading(true);
    const token = localStorage.getItem('auth_token');
    try {
      const [resSantri, resAbsensi] = await Promise.all([
        fetch(`/api/santri?status=aktif&limit=500`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/absensi?tanggal=${encodeURIComponent(tanggalAktif)}&limit=200`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const dataSantri = await resSantri.json();
      const dataAbsensi = await resAbsensi.json();

      // Susun daftar santri aktif: urut no absen, lalu nama
      let daftar = [];
      if (dataSantri.success) {
        daftar = [...(dataSantri.data || [])].sort((a, b) => {
          const aAbsen = a.no_absen ?? Infinity;
          const bAbsen = b.no_absen ?? Infinity;
          if (aAbsen !== bAbsen) return aAbsen - bAbsen;
          return a.nama_lengkap.localeCompare(b.nama_lengkap, 'id');
        });
      } else {
        setError(dataSantri.pesan || 'Gagal memuat daftar santri');
      }

      // Pre-fill status dari absensi yang sudah tersimpan pada tanggal tersebut
      const petaStatus = {};
      if (dataAbsensi.success) {
        (dataAbsensi.data || []).forEach((row) => {
          if (row.santri_id) petaStatus[row.santri_id] = row.status;
        });
      }

      setSantriList(daftar);
      setStatusMap(petaStatus);
    } catch {
      setError('Gagal memuat data absensi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    muatData(tanggal);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tanggal]);

  // Ringkasan jumlah per status (atas seluruh santri aktif, bukan hasil filter)
  const ringkasan = useMemo(() => {
    const hitung = { hadir: 0, sakit: 0, izin: 0, alpha: 0, belum: 0 };
    santriList.forEach((santri) => {
      const st = statusMap[santri.id];
      if (st && hitung[st] !== undefined) hitung[st] += 1;
      else hitung.belum += 1;
    });
    const terisi = santriList.length - hitung.belum;
    const persen = terisi > 0 ? Math.round((hitung.hadir / terisi) * 100) : 0;
    return { ...hitung, terisi, persen };
  }, [santriList, statusMap]);

  // Filter pencarian nama (client-side)
  const santriTampil = useMemo(() => {
    const q = cariNama.trim().toLowerCase();
    if (!q) return santriList;
    return santriList.filter((s) => (s.nama_lengkap || '').toLowerCase().includes(q));
  }, [santriList, cariNama]);

  // Atur status satu santri
  const aturStatus = (santriId, status) => {
    setStatusMap((prev) => ({ ...prev, [santriId]: status }));
  };

  // Klik cepat: tandai semua santri Hadir
  const tandaiSemuaHadir = () => {
    setStatusMap((prev) => {
      const berikutnya = { ...prev };
      santriList.forEach((s) => { berikutnya[s.id] = 'hadir'; });
      return berikutnya;
    });
    setError('');
    setSuccess('Semua santri ditandai Hadir. Periksa kembali lalu klik Simpan Absensi.');
  };

  // Buka modal konfirmasi PIN sebelum menyimpan
  const bukaKonfirmasiSimpan = () => {
    if (ringkasan.terisi === 0) {
      setSuccess('');
      setError('Belum ada santri yang diberi status absensi');
      return;
    }
    setError('');
    setShowConfirm(true);
  };

  // Simpan absensi (dipanggil ConfirmDialog dengan PIN terisi)
  const simpanAbsensi = async (pin) => {
    const data = santriList
      .filter((s) => statusMap[s.id]) // hanya santri yang statusnya dipilih
      .map((s) => ({ santri_id: s.id, status: statusMap[s.id] }));

    if (data.length === 0) {
      setShowConfirm(false);
      setError('Belum ada santri yang diberi status absensi');
      return;
    }

    setSaving(true);
    setError('');
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch('/api/absensi', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ tanggal, data, pin }),
      });
      const hasil = await res.json();
      setShowConfirm(false);
      if (hasil.success) {
        setSuccess(hasil.pesan || 'Absensi berhasil disimpan');
        await muatData(tanggal);
      } else {
        setError(hasil.pesan || 'Gagal menyimpan absensi');
      }
    } catch {
      setShowConfirm(false);
      setError('Gagal menyimpan absensi');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header halaman: judul, indikator tanggal terpilih, tombol refresh */}
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Absensi Santri</h1>
          <p className="text-gray-500">Catat kehadiran santri per tanggal</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600 font-medium">{tanggalTampil}</span>
          <button
            type="button"
            onClick={() => muatData(tanggal)}
            title="Muat ulang data"
            disabled={loading || saving}
            className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            <svg className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      {/* Banner notifikasi sukses/gagal */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 flex items-start justify-between gap-2">
          <span className="text-sm">{error}</span>
          <button onClick={() => setError('')} className="text-sm font-medium underline shrink-0">Tutup</button>
        </div>
      )}
      {success && (
        <div className="p-4 bg-green-50 border border-green-200 rounded-lg text-green-700 flex items-start justify-between gap-2">
          <span className="text-sm">{success}</span>
          <button onClick={() => setSuccess('')} className="text-sm font-medium underline shrink-0">Tutup</button>
        </div>
      )}

      {/* Kontrol: pilih tanggal, cari nama, aksi cepat */}
      <div className="card">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div>
            <label htmlFor="tanggal-absensi" className="input-label">Tanggal Absensi</label>
            <input
              id="tanggal-absensi"
              type="date"
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label htmlFor="cari-nama-santri" className="input-label">Cari Nama Santri</label>
            <input
              id="cari-nama-santri"
              type="text"
              value={cariNama}
              onChange={(e) => setCariNama(e.target.value)}
              placeholder="Nama santri..."
              className="input-field"
            />
          </div>
          <div>
            <button
              type="button"
              onClick={tandaiSemuaHadir}
              disabled={loading || santriList.length === 0}
              className="btn-secondary w-full inline-flex items-center justify-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Tandai Semua Hadir
            </button>
          </div>
          <div>
            <button
              type="button"
              onClick={bukaKonfirmasiSimpan}
              disabled={loading || saving || santriList.length === 0}
              className="btn-primary w-full inline-flex items-center justify-center gap-2"
            >
              {saving ? (
                <>
                  <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Menyimpan...
                </>
              ) : `Simpan Absensi (${ringkasan.terisi})`}
            </button>
          </div>
        </div>
      </div>

      {/* Ringkasan status + persentase kehadiran */}
      <div className="card animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="font-semibold text-gray-800">Ringkasan</h3>
          <span className="text-sm font-semibold text-green-700">
            Persentase Kehadiran: {ringkasan.persen}%
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="badge badge-success gap-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
            Hadir: {ringkasan.hadir}
          </span>
          <span className="badge badge-warning gap-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z" /></svg>
            Sakit: {ringkasan.sakit}
          </span>
          <span className="badge badge-info gap-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            Izin: {ringkasan.izin}
          </span>
          <span className="badge badge-danger gap-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            Alpha: {ringkasan.alpha}
          </span>
          <span className="badge bg-gray-100 text-gray-600 gap-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14" /></svg>
            Belum Diisi: {ringkasan.belum}
          </span>
        </div>
      </div>

      {/* Tabel daftar santri */}
      <div className="card animate-fade-in">
        <h3 className="font-semibold text-gray-800 mb-4">Daftar Santri ({santriTampil.length})</h3>

        {loading ? (
          <SkeletonTable rows={6} cols={4} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="table-header">
                  <th className="px-4 py-3 text-left">No Absen</th>
                  <th className="px-4 py-3 text-left">Nama</th>
                  <th className="px-4 py-3 text-left">Jilid/Kelas</th>
                  <th className="px-4 py-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {santriTampil.length === 0 ? (
                  <tr>
                    <td colSpan="4">
                      <div className="empty-state">
                        <svg className="w-12 h-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                        </svg>
                        <p className="mt-3 text-sm font-medium text-gray-600">Tidak ada santri aktif</p>
                        <p className="mt-1 text-xs text-gray-400">Coba ubah pencarian atau muat ulang data</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  santriTampil.map((santri) => (
                    <tr key={santri.id} className="table-row">
                      <td className="px-4 py-3 font-mono text-sm">{santri.no_absen != null ? santri.no_absen : '-'}</td>
                      <td className="px-4 py-3 font-medium">{santri.nama_lengkap}</td>
                      <td className="px-4 py-3 text-sm text-gray-600">{santri.jilid || '-'}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {OPSI_STATUS.map((opsi) => {
                            const aktif = statusMap[santri.id] === opsi.nilai;
                            return (
                              <button
                                key={opsi.nilai}
                                type="button"
                                onClick={() => aturStatus(santri.id, opsi.nilai)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors duration-200 ${
                                  aktif ? opsi.aktif : opsi.nonAktif
                                }`}
                              >
                                <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" d={opsi.ikon} />
                                </svg>
                                {opsi.label}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal konfirmasi PIN sebelum simpan absensi */}
      <ConfirmDialog
        open={showConfirm}
        onClose={() => setShowConfirm(false)}
        onConfirm={simpanAbsensi}
        title="Konfirmasi Simpan Absensi"
        message={`Simpan absensi ${ringkasan.terisi} santri untuk tanggal ${tanggalTampil}?`}
        confirmText="Simpan Absensi"
        cancelText="Batal"
        variant="info"
        requirePin
        loading={saving}
      />
    </div>
  );
}
