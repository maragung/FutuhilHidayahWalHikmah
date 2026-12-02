'use client';

import { useState, useEffect, Suspense, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { safeHexColor } from '@/lib/color';
import { createIdempotencyKey } from '@/lib/client-idempotency';

/**
 * Bayar SPP – menggunakan /api/pembayaran/status untuk data bulan_status
 * yang dihitung di sisi server. Bulan wajib selalu mulai dari bulan mendaftar,
 * bukan dari Januari.
 */
function BayarPageInner() {
  const searchParams = useSearchParams();
  const santriIdParam = searchParams.get('santri');
  const TAHUN_STORAGE_KEY = 'bayar_spp_selected_tahun';

  const [statusLoading, setStatusLoading] = useState(false);
  const [refreshingSantri, setRefreshingSantri] = useState(false);
  const [statusList, setStatusList] = useState([]);
  const [selectedSantri, setSelectedSantri] = useState(null);
  const [search, setSearch] = useState('');
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [selectedBulan, setSelectedBulan] = useState([]);
  const [nominal, setNominal] = useState(0);
  const [abaikanAturanNominal, setAbaikanAturanNominal] = useState(false);
  const [metodeBayar, setMetodeBayar] = useState('Tunai');
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [feedbackModal, setFeedbackModal] = useState({ show: false, type: 'success', message: '' });
  const [paidPayments, setPaidPayments] = useState({});
  const [pin, setPin] = useState('');
  const [cancelModal, setCancelModal] = useState({ show: false, payment: null, bulan: null, cancelPin: '' });
  const [editModal, setEditModal] = useState({ show: false, payment: null, bulan: null, editNominal: '', editPin: '', editLunas: true });
  const [selectedCancelBulan, setSelectedCancelBulan] = useState([]);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [canAbaikanNominal, setCanAbaikanNominal] = useState(false);
  const [sortSantri, setSortSantri] = useState('no_absen');
  const [kuitansiLoadingId, setKuitansiLoadingId] = useState(null); // id pembayaran yang kuitansinya sedang diunduh
  const [settings, setSettings] = useState({
    nominal_spp_non_subsidi: '40000',
    nominal_spp_subsidi: '30000',
    warna_non_subsidi: '#04B816',
    warna_subsidi: '#045EB8',
    tahun_mulai_pembukuan: String(new Date().getFullYear()),
  });

  const namaBulan = ['Januari','Februari','Maret','April','Mei','Juni',
                     'Juli','Agustus','September','Oktober','November','Desember'];
  const statusRequestSeq = useRef(0);
  const warnaNonSubsidi = safeHexColor(settings.warna_non_subsidi, '#04B816');
  const warnaSubsidi    = safeHexColor(settings.warna_subsidi,     '#045EB8');

  const formatCurrency = (amount) => new Intl.NumberFormat('id-ID', {
    style: 'currency', currency: 'IDR', minimumFractionDigits: 0,
  }).format(amount || 0);

  useEffect(() => {
    if (!error) return;
    setFeedbackModal({ show: true, type: 'error', message: error });
  }, [error]);

  useEffect(() => {
    if (!success) return;
    setFeedbackModal({ show: true, type: 'success', message: success });
  }, [success]);

  const getYearOptions = () => {
    const currentYear = new Date().getFullYear();
    const startYear = parseInt(settings.tahun_mulai_pembukuan || currentYear);
    const years = [];
    for (let year = currentYear + 1; year >= startYear; year--) years.push(year);
    return years;
  };

  useEffect(() => {
    try {
      const savedYear = parseInt(localStorage.getItem(TAHUN_STORAGE_KEY) || '', 10);
      if (Number.isInteger(savedYear) && savedYear >= 2000 && savedYear <= 2100) {
        setTahun(savedYear);
      }
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(TAHUN_STORAGE_KEY, String(tahun));
    } catch {}
  }, [tahun]);

  // ── Fetch pengaturan & role ────────────────────────────────────────────────
  useEffect(() => {
    const fetchSettings = async () => {
      const token = localStorage.getItem('auth_token');
      try {
        const res  = await fetch('/api/pengaturan', { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json();
        if (data.success) {
          setSettings(prev => ({ ...prev, ...data.data }));
          const startYear = parseInt(data.data.tahun_mulai_pembukuan || new Date().getFullYear());
          const savedYear = parseInt(localStorage.getItem(TAHUN_STORAGE_KEY) || '', 10);
          const hasSavedYear = Number.isInteger(savedYear);
          if (!hasSavedYear) {
            setTahun((prev) => (prev < startYear ? startYear : prev));
          }
        }
      } catch {}
    };
    fetchSettings();
    try {
      const admin = JSON.parse(localStorage.getItem('admin_data') || '{}');
      setCanAbaikanNominal(['Pimpinan TPQ','Bendahara','Sekretaris'].includes(admin.jabatan));
    } catch { setCanAbaikanNominal(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Fetch status pembayaran (menggantikan /api/santri?status=aktif) ────────
  // Endpoint ini menghitung bulan_status di sisi server berdasarkan tgl_mendaftar,
  // tgl_nonaktif, dll. – sehingga "mulai dari bulan mendaftar" selalu tepat.
  const fetchStatusList = async (selectedTahun, keepSelected, options = {}) => {
    const { manual = false } = options;
    const token = localStorage.getItem('auth_token');
    const requestId = ++statusRequestSeq.current;
    setStatusLoading(true);
    if (manual) setRefreshingSantri(true);
    try {
      const res  = await fetch(`/api/pembayaran/status?tahun=${selectedTahun}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (requestId !== statusRequestSeq.current) return;
      if (data.success) {
        const list = data.data;
        setStatusList(list);

        if (keepSelected) {
          // Sinkronkan selectedSantri dengan data terbaru
          const updated = list.find(s => s.id === keepSelected);
          if (updated) {
            setSelectedSantri(updated);
            if (!abaikanAturanNominal) setNominal(updated.nominal_spp || 0);
            fetchPaidPayments(updated.id, selectedTahun);
          }
        } else if (santriIdParam) {
          const found = list.find(s => s.id === parseInt(santriIdParam));
          if (found) {
            setSelectedSantri(found);
            setNominal(found.nominal_spp || 0);
            fetchPaidPayments(found.id, selectedTahun);
          }
        }
      }
    } catch {
      setError('Gagal memuat data santri');
    } finally {
      if (requestId === statusRequestSeq.current) {
        setStatusLoading(false);
        if (manual) setRefreshingSantri(false);
      }
    }
  };

  useEffect(() => {
    fetchStatusList(tahun, selectedSantri?.id);
    setSelectedBulan([]);
    setPaidPayments({});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tahun]);

  // ── Fetch riwayat pembayaran (untuk ID invoice, fitur batalkan) ───────────
  const fetchPaidPayments = async (santriId, selectedTahun) => {
    if (!santriId) return;
    const token  = localStorage.getItem('auth_token');
    const useYear = selectedTahun || tahun;
    try {
      const res  = await fetch(`/api/pembayaran?santri_id=${santriId}&tahun=${useYear}&limit=12`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        const payments = {};
        data.data.forEach(p => {
          payments[p.bulan_spp] = {
            id:           p.id,
            kode_invoice: p.kode_invoice,
            nominal:      p.nominal,
            status_bayar: p.status_bayar,
            tgl_bayar:    p.tgl_bayar,
            metode_bayar: p.metode_bayar,
          };
        });
        setPaidPayments(payments);
      }
    } catch {}
  };

  // ── Helper: baca bulan_status dari server ──────────────────────────────────
  const getBulanInfo = (bulan) => {
    if (!selectedSantri) return { wajib: false, dibayar: false, belum_lunas: false, alasan: null, canSelectWithManualNominal: false };
    const st = selectedSantri.bulan_status?.[bulan];
    if (!st) return { wajib: false, dibayar: false, belum_lunas: false, alasan: null, canSelectWithManualNominal: false };
    
    // Cek apakah bulan ini sudah dibayar tapi statusnya belum_lunas
    const payment = paidPayments[bulan];
    const isBelumLunas = payment?.status_bayar === 'belum_lunas' || payment?.metode_bayar === 'Belum Lunas';
    
    return {
      wajib: !!st.wajib,
      dibayar: !!st.dibayar,
      belum_lunas: isBelumLunas,
      alasan: st.alasan || null,
      canSelectWithManualNominal: !!st.canSelectWithManualNominal,
    };
  };

  const getEarliestUnpaid = () => {
    if (!selectedSantri) return null;
    for (let b = 1; b <= 12; b++) {
      const { wajib, dibayar, belum_lunas } = getBulanInfo(b);
      // Jika belum dibayar ATAU sudah dibayar tapi statusnya belum_lunas
      if (wajib && (!dibayar || belum_lunas)) return b;
    }
    return null;
  };

  const getBulanMulai = () => {
    if (!selectedSantri) return null;
    for (let b = 1; b <= 12; b++) {
      if (getBulanInfo(b).wajib) return b;
    }
    return null;
  };

  // ── Pilih bulan (berurutan untuk wajib, manual untuk nonaktif) ──────────────
  const handleBulanChange = (bulan) => {
    const { wajib, dibayar, canSelectWithManualNominal } = getBulanInfo(bulan);
    if (dibayar) return;
    
    // Bulan wajib harus berurutan dari earliest unpaid
    if (wajib) {
      const earliest = getEarliestUnpaid();
      if (!earliest) return;
      setSelectedBulan(prev => {
        if (prev.includes(bulan)) {
          const sorted = [...prev].sort((a, b) => a - b);
          if (bulan !== sorted[sorted.length - 1]) return prev;
          return prev.filter(b => b !== bulan);
        }
        const sorted = [...prev].sort((a, b) => a - b);
        const expectedNext = sorted.length === 0 ? earliest : sorted[sorted.length - 1] + 1;
        if (bulan !== expectedNext) return prev;
        return [...prev, bulan].sort((a, b) => a - b);
      });
    } 
    // Bulan nonaktif bisa dipilih jika user bisa tulis nominal manual
    else if (canSelectWithManualNominal && canAbaikanNominal) {
      setSelectedBulan(prev => {
        if (prev.includes(bulan)) {
          return prev.filter(b => b !== bulan);
        }
        return [...prev, bulan].sort((a, b) => a - b);
      });
    }
  };

  // ── Submit pembayaran ──────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!selectedSantri || selectedBulan.length === 0) return;
    if (!pin) { setError('PIN wajib diisi untuk verifikasi'); return; }

    // Cek apakah ada bulan nonaktif yang dipilih
    let hasNonaktifMonth = false;
    for (const bulan of selectedBulan) {
      const { canSelectWithManualNominal } = getBulanInfo(bulan);
      if (canSelectWithManualNominal) {
        hasNonaktifMonth = true;
        break;
      }
    }

    // Jika ada bulan nonaktif, wajib input nominal manual
    if (hasNonaktifMonth && !abaikanAturanNominal) {
      setError('Bulan nonaktif memerlukan input nominal manual. Harap centang "Input nominal manual".');
      return;
    }

    setSubmitLoading(true);
    setError('');
    const token = localStorage.getItem('auth_token');
    try {
      const res  = await fetch('/api/pembayaran', {
        method:  'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-client-timezone': Intl.DateTimeFormat().resolvedOptions().timeZone,
          'x-client-tz-offset': String(-new Date().getTimezoneOffset()),
          'x-idempotency-key': createIdempotencyKey('spp')
        },
        body:    JSON.stringify({
          santri_id:              selectedSantri.id,
          bulan_list:             selectedBulan,
          tahun_spp:              tahun,
          nominal_per_bulan:      nominal,
          status_bayar:           metodeBayar === 'Belum Lunas' ? 'belum_lunas' : 'lunas',
          abaikan_aturan_nominal: abaikanAturanNominal,
          metode_bayar:           metodeBayar,
          pin,
        }),
      });
      const data = await res.json();
      if (data.success) {
        const santriInfo = selectedSantri?.no_absen != null 
          ? `#${selectedSantri.no_absen} - ${selectedSantri.nama_lengkap}`
          : selectedSantri?.nama_lengkap;
        setSuccess(`Pembayaran ${selectedBulan.length} bulan berhasil dicatat!\n${santriInfo}`);
        setShowConfirm(false);
        setSelectedBulan([]);
        setPin('');
        await fetchStatusList(tahun, selectedSantri.id);
        await fetchPaidPayments(selectedSantri.id, tahun);
      } else {
        setError(data.pesan);
      }
    } catch {
      setError('Gagal menyimpan pembayaran');
    } finally {
      setSubmitLoading(false);
    }
  };

  // ── Batalkan pembayaran ────────────────────────────────────────────────────
  const handleCancelPayment = async () => {
    if (!cancelModal.cancelPin) { setError('PIN wajib diisi'); return; }
    const selectedIds = selectedCancelBulan
      .map((bulan) => paidPayments[bulan]?.id)
      .filter((id) => Number.isInteger(id));
    if (selectedIds.length === 0) {
      setError('Pilih minimal 1 pembayaran yang valid untuk dibatalkan');
      return;
    }

    setCancelLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      const res  = await fetch('/api/pembayaran', {
        method:  'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body:    JSON.stringify({ ids: selectedIds, pin: cancelModal.cancelPin }),
      });
      const data = await res.json();
      if (data.success) {
        const santriInfo = selectedSantri?.no_absen != null 
          ? `#${selectedSantri.no_absen} - ${selectedSantri.nama_lengkap}`
          : selectedSantri?.nama_lengkap;
        if (selectedCancelBulan.length > 1) {
          setSuccess(`${selectedCancelBulan.length} pembayaran berhasil dibatalkan\n${santriInfo}`);
        } else {
          setSuccess(`Pembayaran bulan ${namaBulan[cancelModal.bulan - 1]} berhasil dibatalkan\n${santriInfo}`);
        }
        setCancelModal({ show: false, payment: null, bulan: null, cancelPin: '' });
        setSelectedCancelBulan([]);
        await fetchStatusList(tahun, selectedSantri.id);
        await fetchPaidPayments(selectedSantri.id, tahun);
      } else {
        setError(data.pesan || 'Gagal membatalkan pembayaran');
      }
    } catch {
      setError('Terjadi kesalahan saat membatalkan pembayaran');
    } finally {
      setCancelLoading(false);
    }
  };

  // ── Edit pembayaran (update nominal) ───────────────────────────────────────
  const handleEditPayment = async () => {
    if (!editModal.editNominal || !editModal.editPin) {
      setError('Nominal dan PIN wajib diisi');
      return;
    }

    setSubmitLoading(true);
    setError('');
    const token = localStorage.getItem('auth_token');
    
    try {
      const res = await fetch('/api/pembayaran', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: editModal.payment.id,
          nominal: parseFloat(editModal.editNominal),
          status_bayar: editModal.editLunas ? 'lunas' : 'belum_lunas',
          metode_bayar: editModal.editLunas ? 'Tunai' : 'Belum Lunas',
          pin: editModal.editPin,
        }),
      });
      
      const data = await res.json();
      
      if (data.success) {
        const santriInfo = selectedSantri?.no_absen != null 
          ? `#${selectedSantri.no_absen} - ${selectedSantri.nama_lengkap}`
          : selectedSantri?.nama_lengkap;
        const statusText = editModal.editLunas ? 'dilunasi' : 'dibayar (belum lunas)';
        setSuccess(`Pembayaran bulan ${namaBulan[editModal.bulan - 1]} berhasil ${statusText}!\n${santriInfo}`);
        setEditModal({ show: false, payment: null, bulan: null, editNominal: '', editPin: '', editLunas: true });
        setMetodeBayar('Tunai');
        await fetchStatusList(tahun, selectedSantri.id);
        await fetchPaidPayments(selectedSantri.id, tahun);
        setTimeout(() => setSuccess(''), 3000);
      } else {
        setError(data.pesan);
      }
    } catch {
      setError('Gagal mengupdate pembayaran');
    } finally {
      setSubmitLoading(false);
    }
  };

  // ── Unduh kuitansi PDF pembayaran (hanya untuk pembayaran lunas) ─────────
  const handleDownloadKuitansi = async (payment) => {
    if (!payment?.id || kuitansiLoadingId) return;
    setKuitansiLoadingId(payment.id);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      const res  = await fetch(`/api/pembayaran/${payment.id}/kuitansi`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        let pesan = 'Gagal mengunduh kuitansi';
        try {
          const data = await res.json();
          if (data?.pesan) pesan = data.pesan;
        } catch {}
        setError(pesan);
        return;
      }
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `Kuitansi-${payment.kode_invoice || payment.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError('Gagal mengunduh kuitansi');
    } finally {
      setKuitansiLoadingId(null);
    }
  };

  // ── Derived ────────────────────────────────────────────────────────────────
  const filteredSantri = statusList
    .filter(s =>
      s.nama_lengkap.toLowerCase().includes(search.toLowerCase()) || s.nik.includes(search)
    )
    .sort((a, b) => {
      if (sortSantri === 'no_absen') {
        const aAbsen = a.no_absen ?? Infinity;
        const bAbsen = b.no_absen ?? Infinity;
        if (aAbsen !== bAbsen) return aAbsen - bAbsen;
        return a.nama_lengkap.localeCompare(b.nama_lengkap, 'id');
      }
      return a.nama_lengkap.localeCompare(b.nama_lengkap, 'id');
    });
  const totalBayar     = selectedBulan.length * nominal;
  const earliestUnpaid = getEarliestUnpaid();
  const bulanMulai     = getBulanMulai();
  const paidMonthsDesc = Object.keys(paidPayments)
    .map((b) => parseInt(b, 10))
    .filter((b) => Number.isInteger(b) && b >= 1 && b <= 12)
    .sort((a, b) => b - a);

  const isCancelSelectionAllowed = (bulan) => {
    if (!paidMonthsDesc.length) return false;
    const nextIndex = selectedCancelBulan.length;
    return paidMonthsDesc[nextIndex] === bulan;
  };

  const toggleCancelBulan = (bulan, checked) => {
    setSelectedCancelBulan((prev) => {
      if (checked) {
        const nextIndex = prev.length;
        if (paidMonthsDesc[nextIndex] !== bulan) return prev;
        return [...prev, bulan];
      }

      // Hanya boleh lepas centang paling akhir (LIFO)
      if (prev.length === 0) return prev;
      if (prev[prev.length - 1] !== bulan) return prev;
      return prev.slice(0, -1);
    });
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Bayar SPP</h1>
          <p className="page-subtitle">Catat pembayaran SPP santri</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* ── Panel kiri: Pilih Santri ──────────────────────────────────── */}
        <div className="card lg:col-span-1">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-900">1. Pilih Santri</h3>
            <div className="flex items-center gap-2">
              <select
                value={tahun}
                onChange={(e) => {
                  const selectedYear = parseInt(e.target.value, 10);
                  setTahun(selectedYear);
                  setSelectedBulan([]);
                  setPaidPayments({});
                }}
                title="Pilih tahun pembayaran"
                className="input-field w-auto text-sm py-1"
              >
                {getYearOptions().map(y => <option key={y} value={y}>{y}</option>)}
              </select>
              <button
                type="button"
                onClick={() => {
                  setSelectedBulan([]);
                  setPaidPayments({});
                  fetchStatusList(tahun, selectedSantri?.id, { manual: true });
                }}
                title="Refresh data santri sesuai tahun terpilih"
                className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                disabled={statusLoading || refreshingSantri}
              >
                <svg className={`w-4 h-4 ${(statusLoading || refreshingSantri) ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
              </button>
            </div>
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau NIK..."
            className="input-field mb-2"
          />

          <div className="flex items-center gap-1 mb-3">
            <span className="text-xs text-slate-500 shrink-0">Urut:</span>
            <button
              onClick={() => setSortSantri('no_absen')}
              className={`text-xs px-2 py-1 rounded border transition-colors ${
                sortSantri === 'no_absen'
                  ? 'bg-primary-600 text-white border-primary-600'
                  : 'bg-white text-slate-600 border-slate-300 hover:border-primary-400'
              }`}
            >
              No. Absen
            </button>
            <button
              onClick={() => setSortSantri('nama')}
              className={`text-xs px-2 py-1 rounded border transition-colors ${
                sortSantri === 'nama'
                  ? 'bg-primary-600 text-white border-primary-600'
                  : 'bg-white text-slate-600 border-slate-300 hover:border-primary-400'
              }`}
            >
              Nama
            </button>
          </div>

          {statusLoading ? (
            <div className="flex items-center justify-center h-32 text-slate-400 text-sm gap-2">
              <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Memuat data...
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
              {filteredSantri.length === 0 && (
                <div className="empty-state">
                  <div className="empty-state-icon">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                    </svg>
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-500">Santri tidak ditemukan</p>
                  <p className="mt-1 text-xs text-slate-400">Coba kata kunci lain atau periksa ejaan nama/NIK</p>
                </div>
              )}
              {filteredSantri.map(santri => {
                const warna = santri.is_subsidi ? warnaSubsidi : warnaNonSubsidi;
                return (
                  <button
                    key={santri.id}
                    onClick={() => {
                      setSelectedSantri(santri);
                      setSelectedBulan([]);
                      setPaidPayments({});
                      setAbaikanAturanNominal(false);
                      setNominal(santri.nominal_spp || 0);
                      setMetodeBayar('Tunai');
                      fetchPaidPayments(santri.id, tahun);
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-colors flex items-center gap-3 ${
                      selectedSantri?.id === santri.id
                        ? 'bg-primary-50 border-primary-500 ring-2 ring-primary-500'
                        : 'bg-white border-slate-200 hover:border-primary-300'
                    }`}
                  >
                    <span
                      className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-sm font-bold"
                      style={{ background: santri.is_subsidi ? '#EFF6FF' : '#F0FDF4', color: warna }}
                    >
                      {santri.nama_lengkap?.charAt(0)?.toUpperCase() || '?'}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="font-bold text-sm truncate" style={{ color: warna }}>{santri.nama_lengkap}</span>
                        {santri.no_absen != null && <span className="font-mono text-xs text-slate-400 shrink-0">#{santri.no_absen}</span>}
                      </span>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {`NIK: ${santri.nik}${santri.nama_wali ? ` • Wali: ${santri.nama_wali}` : ''} • Jilid ${santri.jilid}`}
                        {!santri.status_aktif && <span className="text-rose-500"> • Nonaktif</span>}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs" style={{ color: warna }}>
                          {santri.is_subsidi ? 'Subsidi' : 'Non Subsidi'}
                        </span>
                        <span className="text-xs text-slate-400">•</span>
                        <span className="text-xs font-semibold text-slate-600">
                          {formatCurrency(santri.nominal_spp)}/bln
                        </span>
                        {santri.bulan_belum_bayar > 0 && (
                          <span className="ml-auto badge badge-danger">
                            {santri.bulan_belum_bayar} blm
                          </span>
                        )}
                      </div>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* ── Panel kanan: Pilih Bulan ──────────────────────────────────── */}
        <div className="card lg:col-span-2">
          <h3 className="font-semibold text-slate-900 mb-4">2. Pilih Bulan Pembayaran</h3>

          {!selectedSantri ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <p className="text-sm text-slate-500">Pilih santri terlebih dahulu</p>
            </div>
          ) : (
            <>
              {/* Info santri terpilih */}
              <div className="mb-4 p-3 rounded-lg border border-slate-200 bg-slate-50">
                <p className="font-medium" style={{ color: selectedSantri.is_subsidi ? warnaSubsidi : warnaNonSubsidi }}>
                  {selectedSantri.nama_lengkap}
                </p>
                <p className="text-sm text-slate-500 mt-0.5">
                  NIK: {selectedSantri.nik} • {selectedSantri.jilid}
                  {selectedSantri.tgl_mendaftar && (
                    <> • Terdaftar: {new Date(selectedSantri.tgl_mendaftar).toLocaleDateString('id-ID', { year: 'numeric', month: 'long' })}</>
                  )}
                </p>
                <div className="flex flex-wrap gap-2 mt-2 text-xs">
                  <span className="px-2 py-0.5 rounded-full font-medium inline-flex items-center gap-1.5"
                    style={{ background: selectedSantri.is_subsidi ? '#EFF6FF' : '#F0FDF4', color: selectedSantri.is_subsidi ? warnaSubsidi : warnaNonSubsidi }}>
                    <span className="w-2 h-2 rounded-full inline-block" style={{ background: selectedSantri.is_subsidi ? warnaSubsidi : warnaNonSubsidi }} />
                    {selectedSantri.is_subsidi ? 'Subsidi' : 'Non Subsidi'}
                  </span>
                  <span className="badge badge-info">
                    SPP: {formatCurrency(selectedSantri.nominal_spp)}/bln
                  </span>
                  {earliestUnpaid ? (
                    <span className="badge badge-danger">
                      Tunggakan dari: <strong>{namaBulan[earliestUnpaid - 1]} {tahun}</strong>
                    </span>
                  ) : selectedSantri.bulan_wajib > 0 ? (
                    <span className="badge badge-success">
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      Lunas {tahun}
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Grid bulan */}
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 mb-5">
                {namaBulan.map((nama, index) => {
                  const bulan            = index + 1;
                  const { wajib, dibayar, belum_lunas, alasan, canSelectWithManualNominal } = getBulanInfo(bulan);
                  const isSelected       = selectedBulan.includes(bulan);
                  const selectedSorted   = [...selectedBulan].sort((a, b) => a - b);
                  const expectedNext     = selectedSorted.length === 0
                    ? earliestUnpaid
                    : selectedSorted[selectedSorted.length - 1] + 1;
                  
                  // Cek apakah ada bulan sebelumnya yang belum lunas
                  const hasBelumLunasBefore = (() => {
                    for (let b = 1; b < bulan; b++) {
                      const info = getBulanInfo(b);
                      if (info.belum_lunas) return true;
                    }
                    return false;
                  })();
                  
                  // Bisa dipilih jika: wajib, belum dibayar, urutan benar, dan tidak ada belum_lunas sebelumnya
                  const canSelect        = wajib && !dibayar && !belum_lunas && bulan === expectedNext && !hasBelumLunasBefore;
                  const canSelectNonaktif = canSelectWithManualNominal && !dibayar && canAbaikanNominal && !hasBelumLunasBefore;
                  const isBeforeReg      = !wajib && alasan === 'Belum Terdaftar';
                  const isNonaktif       = !wajib && alasan === 'Nonaktif';

                  // Sebelum pendaftaran → ungu
                  if (isBeforeReg) {
                    return (
                      <div key={bulan}
                        className="p-3 rounded-lg border-2 bg-purple-50 border-purple-200 text-center cursor-not-allowed"
                        title="Sebelum tanggal pendaftaran – tidak wajib dibayar">
                        <p className="text-sm text-purple-500 font-medium">{nama.substring(0,3)}</p>
                        <svg className="w-4 h-4 mx-auto mt-1 text-purple-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728L5.636 5.636" />
                        </svg>
                      </div>
                    );
                  }

                  // Nonaktif → bisa dipilih jika setting nominal manual, atau unclickable
                  if (isNonaktif) {
                    // Jika selected, tampilkan sama seperti bulan wajib yang selected
                    if (isSelected) {
                      return (
                        <button key={bulan}
                          onClick={() => handleBulanChange(bulan)}
                          className="p-3 rounded-lg border-2 bg-primary-600 border-primary-600 text-white text-center hover:bg-primary-700 transition-colors"
                          title="Nonaktif - dipilih untuk input manual. Klik untuk hapus.">
                          <p className="text-sm font-medium">{nama.substring(0,3)}</p>
                          <svg className="w-4 h-4 mx-auto mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                        </button>
                      );
                    }
                    // Jika bisa dipilih (admin dengan akses nominal manual)
                    if (canSelectNonaktif) {
                      return (
                        <button key={bulan}
                          onClick={() => handleBulanChange(bulan)}
                          className="p-3 rounded-lg border-2 bg-orange-50 border-orange-300 text-center hover:bg-orange-100 cursor-pointer transition-colors"
                          title="Nonaktif - bisa dipilih untuk input nominal manual">
                          <p className="text-sm text-orange-600 font-medium">{nama.substring(0,3)}</p>
                          <svg className="w-4 h-4 mx-auto mt-1 text-orange-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        </button>
                      );
                    }
                    // Tidak bisa dipilih
                    return (
                      <div key={bulan}
                        className="p-3 rounded-lg border-2 bg-orange-50 border-orange-200 text-center cursor-not-allowed"
                        title="Santri nonaktif pada bulan ini">
                        <p className="text-sm text-orange-400 font-medium">{nama.substring(0,3)}</p>
                        <svg className="w-4 h-4 mx-auto mt-1 text-orange-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </div>
                    );
                  }

                  // Sudah lunas → hijau, klik untuk detail/batalkan
                  if (dibayar) {
                    const payment = paidPayments[bulan];
                    const isBelumLunas = payment?.status_bayar === 'belum_lunas' || payment?.metode_bayar === 'Belum Lunas';
                    
                    if (isBelumLunas) {
                      // Belum lunas → orange dengan simbol peringatan
                      return (
                        <button key={bulan}
                          onClick={() => setEditModal({ 
                            show: true, 
                            payment: payment, 
                            bulan: bulan, 
                            editNominal: String(nominal), 
                            editPin: '',
                            editLunas: true
                          })}
                          className="p-3 rounded-lg border-2 bg-orange-100 border-orange-300 text-orange-700 text-center hover:bg-orange-200 transition-colors"
                          title={`${nama} – Belum Lunas (${formatCurrency(payment?.nominal || 0)}) - Klik untuk edit`}>
                          <p className="text-sm font-medium">{nama.substring(0,3)}</p>
                          <svg className="w-4 h-4 mx-auto mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                          </svg>
                          <p className="text-xs mt-0.5">{formatCurrency(payment?.nominal || 0)}</p>
                        </button>
                      );
                    }
                    
                    // Lunas → hijau dengan centang
                    return (
                      <button key={bulan}
                        className="p-3 rounded-lg border-2 bg-primary-100 border-primary-300 text-primary-700 text-center hover:bg-primary-200 transition-colors"
                        title={`${nama} – Lunas`}>
                        <p className="text-sm font-medium">{nama.substring(0,3)}</p>
                        <svg className="w-4 h-4 mx-auto mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      </button>
                    );
                  }

                  // Dipilih (termasuk yang di tengah urutan)
                  if (isSelected) {
                    return (
                      <button key={bulan}
                        onClick={() => handleBulanChange(bulan)}
                        className="p-3 rounded-lg border-2 bg-primary-600 border-primary-600 text-white text-center hover:bg-primary-700 transition-colors"
                        title="Klik untuk hapus pilihan">
                        <p className="text-sm font-medium">{nama.substring(0,3)}</p>
                        <svg className="w-4 h-4 mx-auto mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      </button>
                    );
                  }

                  // Bisa dipilih (giliran berikutnya)
                  if (canSelect) {
                    return (
                      <button key={bulan}
                        onClick={() => handleBulanChange(bulan)}
                        className="p-3 rounded-lg border-2 bg-slate-100 border-slate-200 text-slate-700 hover:border-primary-400 hover:bg-primary-50 text-center transition-colors"
                        title={`Bayar ${nama}`}>
                        <p className="text-sm font-medium">{nama.substring(0,3)}</p>
                        <svg className="w-4 h-4 mx-auto mt-1 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </button>
                    );
                  }

                  // Terkunci (belum giliran)
                  return (
                    <div key={bulan}
                      className="p-3 rounded-lg border-2 bg-slate-50 border-slate-200 text-slate-400 text-center cursor-not-allowed"
                      title="Bayar bulan-bulan sebelumnya terlebih dahulu">
                      <p className="text-sm line-through">{nama.substring(0,3)}</p>
                      <svg className="w-3.5 h-3.5 mx-auto mt-0.5 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                      </svg>
                    </div>
                  );
                })}
              </div>

              {/* Nominal & Metode */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="input-label">
                    Nominal per Bulan
                    {!abaikanAturanNominal && <span className="ml-1 text-xs text-slate-400">(dari pengaturan)</span>}
                  </label>
                  <input
                    type={abaikanAturanNominal ? 'number' : 'text'}
                    value={abaikanAturanNominal ? nominal : formatCurrency(nominal)}
                    onChange={(e) => {
                      if (!abaikanAturanNominal) return;
                      const v = parseInt(e.target.value || '0', 10);
                      setNominal(Number.isNaN(v) ? 0 : v);
                    }}
                    className={`input-field ${!abaikanAturanNominal ? 'bg-slate-100 cursor-not-allowed' : ''}`}
                    readOnly={!abaikanAturanNominal}
                  />
                  <p className="help-text">Setara {formatCurrency(nominal)} per bulan</p>
                  {canAbaikanNominal && (
                    <label className="mt-2 flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={abaikanAturanNominal}
                        className="checkbox-payment"
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAbaikanAturanNominal(checked);
                          if (!checked && selectedSantri) setNominal(selectedSantri.nominal_spp || 0);
                        }}
                      />
                      Masukkan nominal manual
                    </label>
                  )}
                </div>
                <div>
                  <label className="input-label">Metode Pembayaran</label>
                  <select value={metodeBayar} onChange={(e) => setMetodeBayar(e.target.value)} className="input-field">
                    <option value="Tunai">Tunai</option>
                    <option value="Transfer">Transfer</option>
                    <option value="Belum Lunas">Belum Lunas</option>
                  </select>
                  {metodeBayar === 'Belum Lunas' && (
                    <p className="help-text text-orange-600 flex items-start gap-1.5">
                      <svg className="w-4 h-4 shrink-0 -mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                      </svg>
                      Pembayaran akan ditandai sebagai "Belum Lunas" dan ditampilkan dengan tanda peringatan
                    </p>
                  )}
                </div>
              </div>

              {/* Ringkasan live */}
              <div className="card p-4 mb-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="min-w-0">
                    <p className="stat-label">Santri</p>
                    <p className="text-sm font-semibold text-slate-900 truncate">{selectedSantri?.nama_lengkap || '-'}</p>
                  </div>
                  <div>
                    <p className="stat-label">Tahun SPP</p>
                    <p className="text-sm font-semibold text-slate-900">{tahun}</p>
                  </div>
                  <div>
                    <p className="stat-label">Bulan dipilih</p>
                    <p className="text-sm font-semibold text-slate-900">{selectedBulan.length > 0 ? `${selectedBulan.length} bulan` : '-'}</p>
                  </div>
                  <div>
                    <p className="stat-label">Estimasi total</p>
                    <p className="stat-value text-lg text-primary-600">{selectedBulan.length > 0 && nominal > 0 ? formatCurrency(totalBayar) : '-'}</p>
                  </div>
                </div>
                {selectedBulan.length > 0 && (
                  <p className="text-xs text-slate-600 mt-3 pt-3 border-t border-primary-100">
                    Bulan dipilih: <span className="font-medium text-slate-900">{selectedBulan.map(b => namaBulan[b-1]).join(', ')}</span>
                  </p>
                )}
                {abaikanAturanNominal && selectedBulan.length > 0 && (
                  <p className="text-xs text-amber-700 mt-2 flex items-center gap-1">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                    </svg>
                    Nominal diinput manual
                  </p>
                )}
              </div>

              <button
                onClick={() => { setShowConfirm(true); setPin(''); }}
                disabled={selectedBulan.length === 0}
                className={`w-full font-semibold py-2.5 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  abaikanAturanNominal ? 'bg-amber-400 hover:bg-amber-500 text-amber-900' : 'btn-primary'
                }`}
              >
                {abaikanAturanNominal && (
                  <svg className="inline w-4 h-4 mr-1 -mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                  </svg>
                )}
                {selectedBulan.length > 0
                  ? `Proses Pembayaran (${selectedBulan.length} bulan – ${formatCurrency(totalBayar)})`
                  : 'Proses Pembayaran'}
              </button>

              {/* Daftar batalkan pembayaran */}
              {Object.keys(paidPayments).length > 0 && (
                <div className="mt-6 pt-4 border-t border-slate-200">
                    <h4 className="font-medium text-slate-700 mb-3 flex items-center gap-2 text-sm">
                    <svg className="w-4 h-4 text-rose-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                    Batalkan Pembayaran
                  </h4>
                  <p className="text-xs text-slate-500 mb-2">
                    Centang dari bulan terakhir yang dibayar, satu per satu.
                  </p>
                  <div className="table-container">
                    <table className="w-full">
                      <thead>
                        <tr className="table-header">
                          <th className="table-cell text-left">Bulan</th>
                          <th className="table-cell text-left">Nominal</th>
                          <th className="table-cell text-left">Status</th>
                          <th className="table-cell text-left">Kuitansi</th>
                          <th className="table-cell text-center">Batalkan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(paidPayments)
                          .sort(([a],[b]) => parseInt(b)-parseInt(a))
                          .map(([bulan, payment]) => (
                            <tr key={bulan} className="table-row">
                              <td className="table-cell font-medium whitespace-nowrap">{namaBulan[parseInt(bulan)-1]}</td>
                              <td className="table-cell whitespace-nowrap">{formatCurrency(payment.nominal)}</td>
                              <td className="table-cell">
                                {payment.status_bayar === 'lunas'
                                  ? <span className="badge badge-success">Lunas</span>
                                  : <span className="badge badge-warning">Belum Lunas</span>}
                              </td>
                              <td className="table-cell">
                                {payment.status_bayar === 'lunas' && (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleDownloadKuitansi(payment); }}
                                    disabled={kuitansiLoadingId === payment.id}
                                    title="Unduh kuitansi PDF"
                                    className="text-xs px-2 py-1 rounded border border-primary-300 bg-white text-primary-700 font-medium hover:bg-primary-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    {kuitansiLoadingId === payment.id ? 'Memuat...' : 'Kuitansi'}
                                  </button>
                                )}
                              </td>
                              <td className="table-cell text-center">
                                <input
                                  type="checkbox"
                                  checked={selectedCancelBulan.includes(parseInt(bulan, 10))}
                                  disabled={
                                    !selectedCancelBulan.includes(parseInt(bulan, 10)) &&
                                    !isCancelSelectionAllowed(parseInt(bulan, 10))
                                  }
                                  onChange={(e) => toggleCancelBulan(parseInt(bulan, 10), e.target.checked)}
                                  className="checkbox-payment"
                                />
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  {selectedCancelBulan.length > 0 && (
                    <div className="mt-3">
                      <button
                        onClick={() => {
                          const bulan = selectedCancelBulan[0] || null;
                          const payment = bulan ? paidPayments[bulan] || null : null;
                          setCancelModal({ show: true, payment, bulan, cancelPin: '' });
                        }}
                        className="btn-danger w-full"
                      >
                        Batalkan Pembayaran ({selectedCancelBulan.length} bulan)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── Modal Konfirmasi Pembayaran ──────────────────────────────────────── */}
      {showConfirm && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md">
            <h3 className="text-lg font-bold text-slate-900 mb-4">Konfirmasi Pembayaran</h3>
            <div className="space-y-3 mb-6">
              {[
                ['Nama Santri', <span style={{ color: selectedSantri?.is_subsidi ? warnaSubsidi : warnaNonSubsidi }}>{selectedSantri?.nama_lengkap}</span>],
                ['NIK',         selectedSantri?.nik],
                ['Tahun',       tahun],
                ['Bulan',       selectedBulan.map(b => namaBulan[b-1]).join(', ')],
                ['Nominal/Bln', `${formatCurrency(nominal)}${abaikanAturanNominal ? ' (manual)' : ''}`],
                ['Metode',      metodeBayar],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between text-sm">
                  <span className="text-slate-600">{label}</span>
                  <span className="font-medium">{value}</span>
                </div>
              ))}
              <hr />
              <div className="flex justify-between text-lg font-bold">
                <span>Total Bayar</span>
                <span className="text-primary-600">{formatCurrency(totalBayar)}</span>
              </div>
            </div>
            <div className="mb-4">
              <label className="input-label">
                PIN Verifikasi <span className="text-rose-500">*</span>
              </label>
              <input type="password" value={pin} onChange={(e) => setPin(e.target.value)}
                onKeyDown={(e) => { if (e.key==='Enter' && pin && !submitLoading) handleSubmit(); }}
                placeholder="Masukkan PIN Anda (6 digit)" className="input-field" maxLength={6} inputMode="numeric" pattern="[0-9]*" autoFocus />
            </div>
            <div className="flex gap-3">
              <button onClick={() => { setShowConfirm(false); setPin(''); }} className="btn-secondary flex-1">Batal</button>
              <button onClick={handleSubmit} disabled={submitLoading||!pin} className="btn-primary flex-1 inline-flex items-center justify-center gap-2">
                {submitLoading ? (
                  <>
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Memproses...
                  </>
                ) : 'Konfirmasi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Batalkan Pembayaran ────────────────────────────────────────── */}
      {cancelModal.show && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md">
            <h3 className="text-lg font-bold text-slate-900 mb-2">Batalkan Pembayaran</h3>
            <div className="mb-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-xs font-medium text-slate-600 mb-1">Bulan terpilih untuk dibatalkan:</p>
              <p className="text-sm text-slate-900 font-semibold">
                {selectedCancelBulan
                  .map((b) => namaBulan[b - 1])
                  .join(', ')}
              </p>
            </div>
            <div className="p-3 bg-rose-50 rounded-lg mb-4">
              <p className="text-sm text-rose-700">
                {selectedCancelBulan.length > 1
                  ? <>Batalkan <strong>{selectedCancelBulan.length} pembayaran</strong> yang dipilih?</>
                  : <>Batalkan pembayaran bulan <strong>{cancelModal.bulan ? namaBulan[cancelModal.bulan-1] : ''}</strong>?</>}
              </p>
              {cancelModal.payment && (
                <div className="mt-2 text-xs text-rose-600 space-y-0.5">
                  {cancelModal.payment.kode_invoice && <p>Kode: {cancelModal.payment.kode_invoice}</p>}
                  <p>Nominal: {formatCurrency(cancelModal.payment.nominal)}</p>
                  {cancelModal.payment.tgl_bayar && (
                    <p>Tgl Bayar: {new Date(cancelModal.payment.tgl_bayar).toLocaleDateString('id-ID', { day:'2-digit', month:'long', year:'numeric' })}</p>
                  )}
                </div>
              )}
            </div>
            <p className="text-sm text-slate-600 mb-3">Masukkan PIN untuk konfirmasi pembatalan.</p>
            <input type="password" value={cancelModal.cancelPin}
              onChange={(e) => setCancelModal(prev => ({ ...prev, cancelPin: e.target.value }))}
              onKeyDown={(e) => { if (e.key==='Enter' && cancelModal.cancelPin && !cancelLoading) handleCancelPayment(); }}
              placeholder="Masukkan PIN Anda (6 digit)" className="input-field mb-4" maxLength={6} inputMode="numeric" pattern="[0-9]*" autoFocus />
            <div className="flex gap-3">
              <button onClick={() => { setCancelModal({ show: false, payment: null, bulan: null, cancelPin: '' }); setSelectedCancelBulan([]); }} className="btn-secondary flex-1">Tidak</button>
              <button onClick={handleCancelPayment} disabled={cancelLoading||!cancelModal.cancelPin||selectedCancelBulan.length===0} className="btn-danger flex-1 inline-flex items-center justify-center gap-2">
                {cancelLoading ? (
                  <>
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Membatalkan...
                  </>
                ) : 'Ya, Batalkan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Edit Pembayaran (Pelunasan) ────────────────────────────────── */}
      {editModal.show && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md">
            <h3 className="text-lg font-bold text-slate-900 mb-2">Edit Pembayaran</h3>
            <div className="mb-3 p-3 bg-orange-50 border border-orange-200 rounded-lg">
              <p className="text-xs font-medium text-orange-700 mb-1">Pembayaran Belum Lunas:</p>
              <p className="text-sm text-orange-800 font-semibold">
                Bulan {editModal.bulan ? namaBulan[editModal.bulan - 1] : ''}
              </p>
            </div>
            <div className="space-y-3 mb-4">
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">Nominal Saat Ini</span>
                <span className="font-medium">{formatCurrency(editModal.payment?.nominal || 0)}</span>
              </div>
              <hr className="my-2" />
              <div className="flex justify-between text-lg font-bold">
                <span>Update Nominal</span>
              </div>
            </div>
            <div className="mb-3">
              <label className="input-label">
                Nominal Pembayaran
              </label>
              <input 
                type="number" 
                value={editModal.editNominal}
                onChange={(e) => setEditModal(prev => ({ ...prev, editNominal: e.target.value }))}
                placeholder="Masukkan nominal pembayaran" 
                className="input-field" 
                autoFocus 
              />
              <p className="help-text">
                Nominal yang akan dibayarkan: {formatCurrency(parseFloat(editModal.editNominal) || 0)}
              </p>
            </div>
            <div className="mb-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={editModal.editLunas}
                  onChange={(e) => setEditModal(prev => ({ ...prev, editLunas: e.target.checked }))}
                  className="checkbox-payment"
                />
                <svg className="w-4 h-4 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-sm font-medium text-slate-700">
                  Lunasi (tandai sebagai lunas)
                </span>
              </label>
              <p className="help-text ml-6">
                {editModal.editLunas 
                  ? 'Status akan berubah menjadi LUNAS' 
                  : 'Status tetap BELUM LUNAS'}
              </p>
            </div>
            <div className="mb-4">
              <label className="input-label">
                PIN Verifikasi <span className="text-rose-500">*</span>
              </label>
              <input 
                type="password" 
                value={editModal.editPin}
                onChange={(e) => setEditModal(prev => ({ ...prev, editPin: e.target.value }))}
                onKeyDown={(e) => { if (e.key==='Enter' && editModal.editPin && !submitLoading) handleEditPayment(); }}
                placeholder="Masukkan PIN Anda (6 digit)" 
                className="input-field" 
                maxLength={6} 
                inputMode="numeric"
                pattern="[0-9]*"
              />
            </div>
            <div className="flex gap-3">
              <button 
                onClick={() => { setEditModal({ show: false, payment: null, bulan: null, editNominal: '', editPin: '', editLunas: true }); }} 
                className="btn-secondary flex-1"
              >
                Batal
              </button>
              <button 
                onClick={handleEditPayment} 
                disabled={submitLoading || !editModal.editPin} 
                className="btn-primary flex-1 inline-flex items-center justify-center gap-2"
              >
                {submitLoading ? (
                  <>
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Memproses...
                  </>
                ) : 'Bayar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Feedback Sukses / Gagal ─────────────────────────────────── */}
      {feedbackModal.show && (
        <div className="modal-backdrop z-[60]">
          <div className="modal-panel max-w-sm">
            <div className="flex items-start gap-3 mb-4">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${feedbackModal.type === 'success' ? 'bg-primary-100 text-primary-600' : 'bg-rose-100 text-rose-600'}`}>
                {feedbackModal.type === 'success' ? (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M5.07 19h13.86c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.73 3z" />
                  </svg>
                )}
              </div>
              <div>
                <h4 className="text-lg font-semibold text-slate-900">
                  {feedbackModal.type === 'success' ? 'Berhasil' : 'Terjadi Kesalahan'}
                </h4>
                <p className="text-sm text-slate-600 mt-1 whitespace-pre-wrap">{feedbackModal.message}</p>
              </div>
            </div>
            <button
              onClick={() => {
                setFeedbackModal({ show: false, type: 'success', message: '' });
                setError('');
                setSuccess('');
              }}
              className={`w-full py-2.5 rounded-lg font-semibold ${feedbackModal.type === 'success' ? 'btn-primary' : 'btn-danger'}`}
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BayarPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center h-64">
        <svg className="animate-spin h-10 w-10 text-primary-600" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      </div>
    }>
      <BayarPageInner />
    </Suspense>
  );
}
