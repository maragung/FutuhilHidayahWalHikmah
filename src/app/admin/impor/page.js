'use client';

import { useState } from 'react';
import { createIdempotencyKey } from '@/lib/client-idempotency';

// Template CSV per jenis: baris header + 2 baris contoh.
// Template diberi BOM UTF-8 supaya langsung rapi dibuka di Excel.
const TEMPLATE_CSV = {
  santri: [
    'nik,nama_lengkap,jenis_kelamin,jilid,alamat,nama_wali,no_telp_wali,email_wali,tgl_mendaftar,is_subsidi,status_aktif',
    '3201234567890001,Ahmad Fauzi,Laki-laki,Jilid 1,"Jl. Melati No. 10, Rt 02",Bapak Fauzi,081234567890,wali.ahmad@example.com,2023-07-15,false,true',
    '3201234567890002,Fatimah Azzahra,Perempuan,Jilid 2,,Bapak Rahman,082198765432,,2023-07-15,true,true',
  ].join('\n'),
  spp: [
    'nik,tahun,bulan,nominal,tgl_bayar,metode,keterangan',
    // Contoh memakai NIK contoh pada template santri — impor santri dulu
    '3201234567890001,2023,7,40000,2023-07-20,Tunai,SPP Juli 2023',
    '3201234567890001,2023,8,40000,,Transfer,SPP Agustus 2023 (tgl kosong = otomatis)',
  ].join('\n'),
  infak: [
    'nama_donatur,nominal,tgl_terima,catatan',
    'Bapak Hamid,150000,2023-07-16,Infak Jumat',
    'Ibu Nurhayati,"Rp 250.000",2023-08-02,Donasi pengajian',
  ].join('\n'),
  pengeluaran: [
    'judul,nominal,tgl_keluar,kategori,catatan',
    'Gaji Pengajar Juli 2023,1200000,2023-07-31,Gaji,Gaji bulanan pengajar',
    'Listrik dan Air,150000,2023-07-31,Listrik,',
  ].join('\n'),
};

const JENIS_OPTIONS = [
  { value: 'santri', label: 'Santri', labelHalaman: 'Data Santri', halaman: '/admin/santri' },
  { value: 'spp', label: 'SPP', labelHalaman: 'Bayar SPP', halaman: '/admin/bayar' },
  { value: 'infak', label: 'Infak', labelHalaman: 'Infak/Sedekah', halaman: '/admin/infak' },
  { value: 'pengeluaran', label: 'Pengeluaran', labelHalaman: 'Pengeluaran', halaman: '/admin/pengeluaran' },
];

const STATUS_META = {
  valid: { label: 'Valid', kelas: 'badge-success' },
  dilewati: { label: 'Dilewati', kelas: 'badge-warning' },
  error: { label: 'Error', kelas: 'badge-danger' },
};

export default function ImporPage() {
  const [jenis, setJenis] = useState('santri');
  const [csv, setCsv] = useState('');
  const [namaFile, setNamaFile] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Hasil dry-run terakhir yang masih berlaku (untuk jenis + isi csv saat ini)
  const [hasilDryRun, setHasilDryRun] = useState(null);

  // Hasil commit sukses terakhir: { berhasil, dilewati }
  const [hasilCommit, setHasilCommit] = useState(null);

  // Modal PIN — dipakai baik untuk pratinjau (dry run) maupun eksekusi,
  // karena server selalu meminta PIN untuk /api/impor
  const [pin, setPin] = useState('');
  const [aksiModal, setAksiModal] = useState(null); // 'dry_run' | 'commit'

  const formatCurrency = (amount) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(Number(amount) || 0);

  const resetHasil = () => {
    setHasilDryRun(null);
    setHasilCommit(null);
  };

  const ubahJenis = (nilaiBaru) => {
    setJenis(nilaiBaru);
    resetHasil();
    setError('');
    setSuccess('');
  };

  const unduhTemplate = () => {
    const isi = '\uFEFF' + TEMPLATE_CSV[jenis] + '\n';
    const blob = new Blob([isi], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const tautan = document.createElement('a');
    tautan.href = url;
    tautan.download = `template-impor-${jenis}.csv`;
    document.body.appendChild(tautan);
    tautan.click();
    document.body.removeChild(tautan);
    URL.revokeObjectURL(url);
  };

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');
    const reader = new FileReader();
    reader.onload = () => {
      setCsv(String(reader.result || ''));
      setNamaFile(file.name);
      resetHasil();
    };
    reader.onerror = () => {
      setError('Gagal membaca berkas. Coba lagi atau tempel isinya secara manual.');
    };
    reader.readAsText(file);
    // Reset value supaya berkas yang sama bisa dipilih ulang
    e.target.value = '';
  };

  const bukaModalPin = (aksi) => {
    if (!csv.trim()) {
      setError('Unggah berkas CSV atau tempel data terlebih dahulu');
      return;
    }
    setError('');
    setSuccess('');
    setPin('');
    setAksiModal(aksi);
  };

  const kirimImpor = async ({ dryRun, pinFinal }) => {
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/impor', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('auth_token')}`,
          'x-client-timezone': Intl.DateTimeFormat().resolvedOptions().timeZone,
          'x-client-tz-offset': String(-new Date().getTimezoneOffset()),
          'x-idempotency-key': createIdempotencyKey('impor'),
        },
        body: JSON.stringify({ jenis, csv, dry_run: dryRun, pin: pinFinal }),
      });

      const data = await res.json();

      if (data.success) {
        if (dryRun) {
          setHasilDryRun({ ringkasan: data.ringkasan, hasil: data.hasil });
          setHasilCommit(null);
          setError('');
        } else {
          setHasilCommit({
            berhasil: data.ringkasan?.valid ?? 0,
            dilewati: data.ringkasan?.dilewati ?? 0,
          });
          setHasilDryRun(null);
          setSuccess(
            `Impor ${opsiJenis.label} selesai: ${data.ringkasan?.valid ?? 0} data dicatat, ${data.ringkasan?.dilewati ?? 0} dilewati.`
          );
        }
      } else {
        // Commit tertolak karena ada baris error → tampilkan hasil terbaru
        // agar admin tahu baris mana yang harus diperbaiki
        if (!dryRun && data.hasil && data.ringkasan) {
          setHasilDryRun({ ringkasan: data.ringkasan, hasil: data.hasil });
        }
        setError(data.pesan || 'Permintaan impor gagal');
      }
    } catch (err) {
      setError('Gagal menghubungi server. Periksa koneksi lalu coba lagi.');
    } finally {
      setLoading(false);
      setAksiModal(null);
      setPin('');
    }
  };

  const konfirmasiPin = () => {
    if (loading) return;
    if (!pin) {
      setError('PIN wajib diisi');
      return;
    }
    kirimImpor({ dryRun: aksiModal === 'dry_run', pinFinal: pin });
  };

  const ringkasData = (jenisData, data) => {
    if (!data) return '-';
    if (jenisData === 'santri') {
      return `${data.nama_lengkap} (NIK ${data.nik}) — ${data.jilid || 'Jilid 1'} — daftar ${data.tgl_mendaftar}`;
    }
    if (jenisData === 'spp') {
      return `${data.nama_santri} — Bulan ${data.bulan_spp}/${data.tahun_spp} — ${formatCurrency(data.nominal)} — bayar ${data.tgl_bayar} (${data.metode_bayar}, lunas)`;
    }
    if (jenisData === 'infak') {
      return `${data.nama_donatur} — ${formatCurrency(data.nominal)} — terima ${data.tgl_terima}`;
    }
    return `${data.judul} — ${formatCurrency(data.nominal)} — keluar ${data.tgl_keluar} (${data.kategori})`;
  };

  const bolehJalankan =
    hasilDryRun !== null &&
    (hasilDryRun.ringkasan?.error ?? 1) === 0 &&
    (hasilDryRun.ringkasan?.total ?? 0) > 0;

  const opsiJenis = JENIS_OPTIONS.find((j) => j.value === jenis);

  return (
    <div className="space-y-6">
      {/* Judul halaman */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Impor Data Historis</h1>
          <p className="page-subtitle">
            Impor massal data lama TPQ dari berkas CSV — dengan pratinjau (dry run) sebelum ditulis
          </p>
        </div>
      </div>

      {/* Banner error */}
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 flex items-start justify-between gap-2">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup" className="hover:text-rose-900 flex-shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Banner sukses */}
      {success && (
        <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg text-primary-700 flex items-start justify-between gap-2">
          <span>{success}</span>
          <button onClick={() => setSuccess('')} aria-label="Tutup" className="hover:text-primary-900 flex-shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Kartu pengantar */}
      <div className="card">
        <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
          <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Untuk TPQ yang sudah lama berdiri
        </h3>
        <p className="text-sm text-slate-600 mb-3">
          Fitur ini untuk membawa data historis saat TPQ yang sudah lama berdiri berpindah ke sistem
          ini. Unggah data lama dalam format CSV, periksa lewat pratinjau (dry run), lalu jalankan
          impornya. Tanggal lampau otomatis masuk periode laporan yang benar — laporan menghitung
          per tanggal transaksi (tanggal ekonomi), bukan waktu pencatatan.
        </p>
        <div className="text-sm text-slate-600">
          <p className="font-medium text-slate-700 mb-1">Urutan impor yang disarankan:</p>
          <ol className="list-decimal list-inside space-y-1">
            <li>Santri — data induk harus masuk lebih dulu</li>
            <li>SPP — membutuhkan NIK santri yang sudah terdaftar</li>
            <li>Infak/Sedekah — data pemasukan historis</li>
            <li>Pengeluaran — data pengeluaran historis</li>
          </ol>
        </div>
      </div>

      {/* Form impor */}
      <div className="card">
        <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-5">Data Impor</h3>

        <div className="space-y-6">
          {/* Langkah 1: pilih jenis data */}
          <div>
            <div className="flex items-center gap-3 mb-3">
              <span className="w-8 h-8 rounded-full bg-primary-600 text-white font-semibold flex items-center justify-center flex-shrink-0">1</span>
              <h4 className="text-sm font-semibold text-slate-900">Pilih jenis data</h4>
            </div>
            <div className="pl-11">
              <label className="input-label" htmlFor="impor-jenis">Jenis Data</label>
            <select
              id="impor-jenis"
              value={jenis}
              onChange={(e) => ubahJenis(e.target.value)}
              className="input-field"
              disabled={loading}
            >
              {JENIS_OPTIONS.map((opsi) => (
                <option key={opsi.value} value={opsi.value}>{opsi.label}</option>
              ))}
            </select>
              <p className="help-text">
                Data {opsiJenis.label} historis diimpor ke halaman {opsiJenis.labelHalaman}.
              </p>
            </div>
          </div>

          {/* Langkah 2: unggah berkas atau tempel isi CSV */}
          <div>
            <div className="flex items-center gap-3 mb-3">
              <span className={`w-8 h-8 rounded-full font-semibold flex items-center justify-center flex-shrink-0 ${csv.trim() ? 'bg-primary-600 text-white' : 'bg-slate-100 text-slate-400'}`}>2</span>
              <h4 className="text-sm font-semibold text-slate-900">Unggah berkas atau tempel isi CSV</h4>
            </div>
            <div className="pl-11 space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={unduhTemplate}
                  className="btn-secondary inline-flex items-center gap-1.5"
                  disabled={loading}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  Unduh Template
                </button>
                <div className="flex-1 min-w-[240px]">
                  <div className="rounded-xl border-2 border-dashed border-slate-300 hover:border-primary-400 hover:bg-primary-50/30 transition p-2.5">
                    <input
                      type="file"
                      accept=".csv,.txt"
                      onChange={handleFile}
                      disabled={loading}
                      className="block w-full text-sm text-slate-500 file:mr-3 file:py-1.5 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-primary-600 file:text-white hover:file:bg-primary-700 file:cursor-pointer file:transition-colors"
                    />
                  </div>
                  {namaFile && <p className="help-text">Berkas terbaca: {namaFile}</p>}
                </div>
              </div>

              <div>
                <label className="input-label" htmlFor="impor-csv">
                  Isi CSV (unggah berkas di atas, atau tempel manual di sini)
                </label>
                <textarea
                  id="impor-csv"
                  value={csv}
                  onChange={(e) => {
                    setCsv(e.target.value);
                    resetHasil();
                  }}
                  placeholder={TEMPLATE_CSV[jenis].split('\n')[0]}
                  rows={8}
                  className="input-field font-mono text-xs"
                  disabled={loading}
                />
                <p className="help-text">
                  Baris pertama = judul kolom (wajib). Baris kosong dan baris yang diawali # dilewati.
                  Pemisah kolom koma atau titik-koma dikenali otomatis. Maksimal 1000 baris data
                  (sekitar 2 MB) per sekali impor.
                </p>
              </div>

              {jenis === 'spp' && (
                <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg text-sm text-sky-700 flex items-start gap-2">
                  <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>
                    Impor SPP selalu dicatat <strong>lunas</strong> — kolom status pembayaran tidak
                    didukung (kolom status di berkas akan diabaikan). Pembayaran yang sudah tercatat
                    otomatis dilewati, bukan error. Kolom tanggal bayar boleh dikosongkan; kosong berarti
                    tanggal transaksi dihitung otomatis dari periode bulan/tahun.
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Langkah 3: periksa data, lalu jalankan impor */}
          <div>
            <div className="flex items-center gap-3 mb-3">
              <span className={`w-8 h-8 rounded-full font-semibold flex items-center justify-center flex-shrink-0 ${hasilDryRun !== null ? 'bg-primary-600 text-white' : 'bg-slate-100 text-slate-400'}`}>3</span>
              <h4 className="text-sm font-semibold text-slate-900">Periksa data, lalu jalankan impor</h4>
            </div>
            <div className="pl-11 space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => bukaModalPin('dry_run')}
                  disabled={loading || !csv.trim()}
                  className="btn-secondary inline-flex items-center gap-1.5"
                >
                  {loading ? (
                    <>
                      <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Memproses...
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                      </svg>
                      Periksa Data (Dry Run)
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => bukaModalPin('commit')}
                  disabled={loading || !bolehJalankan}
                  className="btn-primary inline-flex items-center gap-1.5"
                >
                  {loading ? (
                    <>
                      <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Memproses...
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      Jalankan Impor
                    </>
                  )}
                </button>
              </div>
              <p className="help-text">
                Jalankan Impor hanya aktif setelah pratinjau (dry run) sukses tanpa baris error.
                Eksekusi bersifat semua-atau-tidak-sama-sekali: bila masih ada baris error, tidak ada
                data yang ditulis.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Panel hasil dry run */}
      {hasilDryRun && (
        <div className="card animate-fade-in">
          <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3 mb-4">Hasil Pemeriksaan (Dry Run)</h3>

          <div className="flex flex-wrap gap-3 mb-4">
            <div className="px-4 py-2 rounded-lg border border-primary-200 bg-primary-50 text-primary-800">
              <span className="font-bold text-lg">{hasilDryRun.ringkasan?.valid ?? 0}</span>
              <span className="text-sm"> baris valid</span>
            </div>
            <div className="px-4 py-2 rounded-lg border border-amber-200 bg-amber-50 text-amber-800">
              <span className="font-bold text-lg">{hasilDryRun.ringkasan?.dilewati ?? 0}</span>
              <span className="text-sm"> dilewati</span>
            </div>
            <div className="px-4 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-800">
              <span className="font-bold text-lg">{hasilDryRun.ringkasan?.error ?? 0}</span>
              <span className="text-sm"> error</span>
            </div>
            <div className="px-4 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
              <span className="font-bold text-lg">{hasilDryRun.ringkasan?.total ?? 0}</span>
              <span className="text-sm"> total baris</span>
            </div>
          </div>

          <p className="text-sm text-slate-500 mb-4">
            Pratinjau saja — belum ada data yang ditulis. Nomor baris mengikuti posisi baris di
            berkas asli (baris header dihitung).
          </p>

          <div className="table-container">
            <table className="w-full">
              <thead>
                <tr className="table-header">
                  <th className="table-cell text-left">Baris</th>
                  <th className="table-cell text-left">Status</th>
                  <th className="table-cell text-left">Pesan</th>
                  <th className="table-cell text-left">Ringkasan Data</th>
                </tr>
              </thead>
              <tbody>
                {(hasilDryRun.hasil ?? []).length === 0 ? (
                  <tr>
                    <td colSpan="4" className="py-10">
                      <div className="empty-state">
                        <p className="text-sm font-medium text-slate-600">Tidak ada baris data</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  (hasilDryRun.hasil ?? []).map((item) => {
                    const meta = STATUS_META[item.status] || { label: item.status, kelas: 'badge-info' };
                    return (
                      <tr key={item.baris} className="table-row">
                        <td className="table-cell font-mono">{item.baris}</td>
                        <td className="table-cell">
                          <span className={`badge ${meta.kelas}`}>{meta.label}</span>
                        </td>
                        <td className="table-cell">{item.pesan || '-'}</td>
                        <td className="table-cell break-words">
                          {ringkasData(jenis, item.data)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Panel sukses commit */}
      {hasilCommit && (
        <div className="card bg-primary-50 border-primary-200 animate-fade-in">
          <h3 className="font-semibold text-primary-800 mb-3 flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Impor Berhasil
          </h3>
          <p className="text-sm text-primary-700 mb-4">
            {hasilCommit.berhasil} data {opsiJenis.label.toLowerCase()} berhasil dicatat dan otomatis masuk jurnal kas
            dengan tanggal ekonomi masing-masing; {hasilCommit.dilewati} baris dilewati karena
            sudah tercatat sebelumnya.
          </p>
          <div className="flex flex-wrap gap-3 text-sm">
            <a
              href="/admin/jurnal"
              className="btn-secondary inline-flex items-center gap-1.5"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Lihat Jurnal Kas
            </a>
            <a
              href={opsiJenis.halaman}
              className="btn-secondary inline-flex items-center gap-1.5"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
              Lihat {opsiJenis.labelHalaman}
            </a>
          </div>
        </div>
      )}

      {/* Modal PIN */}
      {aksiModal && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 className="text-lg font-semibold text-slate-900 mb-2">
              {aksiModal === 'dry_run' ? 'Konfirmasi PIN — Periksa Data' : 'Konfirmasi PIN — Jalankan Impor'}
            </h3>
            <p className="text-sm text-slate-600 mb-4">
              {aksiModal === 'dry_run'
                ? 'Masukkan PIN untuk menjalankan pemeriksaan data (pratinjau, belum ada yang ditulis).'
                : `Masukkan PIN untuk menjalankan impor data ${opsiJenis.label}. Seluruh baris valid akan dicatat sekali jalan.`}
            </p>
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Masukkan PIN (6 digit)"
              className="input-field mb-4"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') konfirmasiPin();
              }}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setAksiModal(null); setPin(''); }}
                className="btn-secondary flex-1"
                disabled={loading}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={konfirmasiPin}
                disabled={loading || !pin}
                className="btn-primary flex-1 inline-flex items-center justify-center gap-1.5"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Memproses...
                  </>
                ) : (
                  aksiModal === 'dry_run' ? 'Periksa Data' : 'Jalankan Impor'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
