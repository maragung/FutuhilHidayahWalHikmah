import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/policy-guard';
import { verifyAuth } from '@/lib/auth';
import { PembayaranSPP, Santri, Pengaturan } from '@/lib/models';
import sequelize from '@/lib/db';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

// Nama bulan bahasa Indonesia
const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

// Nama angka dasar bahasa Indonesia (0-11)
const NAMA_ANGKA = [
  '', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam',
  'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas',
];

// Terbilang untuk angka 0-99
function terbilangDuaDigit(n) {
  if (n === 0) return '';
  if (n < 12) return NAMA_ANGKA[n];
  if (n < 20) return `${NAMA_ANGKA[n - 10]} Belas`;
  const puluhan = Math.floor(n / 10);
  const satuan = n % 10;
  const teksPuluhan = puluhan === 1 ? 'Sepuluh' : `${NAMA_ANGKA[puluhan]} Puluh`;
  return satuan > 0 ? `${teksPuluhan} ${NAMA_ANGKA[satuan]}` : teksPuluhan;
}

// Terbilang untuk angka 0-999
function terbilangTigaDigit(n) {
  if (n === 0) return '';
  const ratusan = Math.floor(n / 100);
  const sisa = n % 100;
  let hasil = '';
  if (ratusan > 0) hasil += ratusan === 1 ? 'Seratus' : `${NAMA_ANGKA[ratusan]} Ratus`;
  const dua = terbilangDuaDigit(sisa);
  if (dua) hasil += hasil ? ` ${dua}` : dua;
  return hasil;
}

// Terbilang sederhana untuk bilangan bulat non-negatif (implementasi lokal, tanpa dependency)
function terbilang(nilai) {
  let n = Math.floor(Math.abs(Number(nilai) || 0));
  if (n === 0) return 'Nol';

  const skala = [
    { angka: 1000000000000, nama: 'Triliun' },
    { angka: 1000000000, nama: 'Miliar' },
    { angka: 1000000, nama: 'Juta' },
    { angka: 1000, nama: 'Ribu' },
  ];
  const bagian = [];
  for (const s of skala) {
    const jumlah = Math.floor(n / s.angka);
    if (jumlah > 0) {
      // Khusus seribu: "Seribu", bukan "Satu Ribu"
      if (s.nama === 'Ribu' && jumlah === 1) bagian.push('Seribu');
      else bagian.push(`${terbilangTigaDigit(jumlah)} ${s.nama}`);
      n %= s.angka;
    }
  }
  if (n > 0) bagian.push(terbilangTigaDigit(n));
  return bagian.join(' ');
}

// Format angka menjadi teks dengan pemisah ribuan titik, mis. 125000 -> "125.000"
function formatRupiah(nilai) {
  const n = Math.round(Number(nilai) || 0);
  const negatif = n < 0;
  const teks = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (negatif ? '-' : '') + teks;
}

// Format tanggal panjang Indonesia dengan zona waktu Asia/Jakarta
function tanggalIndonesia(nilai) {
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(nilai ? new Date(nilai) : new Date());
}

// GET /api/pembayaran/[id]/kuitansi — Cetak kuitansi PDF
export async function GET(request, { params }) {
  try {
    // Proteksi akses: hanya role dengan izin lihat modul bayar_spp
    const denied = await requirePermission(request, 'bayar_spp', 'view');
    if (denied) return denied;

    // Ambil data admin yang mencetak (untuk kolom kasir / dicetak oleh)
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }


    const { id } = await params;
    const pembayaran = await PembayaranSPP.findByPk(id, {
      include: [
        // NIK sengaja tidak disertakan di kuitansi (cukup nama & jilid)
        { model: Santri, as: 'santri', attributes: ['id', 'nama_lengkap', 'jilid'] },
      ],
    });
    if (!pembayaran) {
      return NextResponse.json({ success: false, pesan: 'Data pembayaran tidak ditemukan' }, { status: 404 });
    }

    // Kop kuitansi dari tabel pengaturan (dengan nilai bawaan bila kunci kosong)
    const [namaTpq, alamatTpq, teleponTpq] = await Promise.all([
      Pengaturan.getNilai('nama_tpq', 'TPQ Futuhil Hidayah Wal Hikmah'),
      Pengaturan.getNilai('alamat_tpq', ''),
      Pengaturan.getNilai('no_telp_tpq', ''),
    ]);

    const namaSantri   = pembayaran.santri?.nama_lengkap || '-';
    const jilid        = pembayaran.santri?.jilid || '-';
    const nominal      = Number(pembayaran.nominal) || 0;
    const periode      = `${NAMA_BULAN[Number(pembayaran.bulan_spp) - 1] || '-'} ${pembayaran.tahun_spp}`;
    const statusTeks   = pembayaran.status_bayar === 'lunas' ? 'LUNAS' : 'CICILAN - BELUM LUNAS';
    const tanggalCetak = tanggalIndonesia(new Date());
    const tanggalBayar = pembayaran.tgl_bayar ? tanggalIndonesia(pembayaran.tgl_bayar) : '-';

    // Susun dokumen PDF kuitansi (A4 portrait)
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const lebar = doc.internal.pageSize.getWidth();

    // Kop TPQ
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(String(namaTpq || 'TPQ Futuhil Hidayah Wal Hikmah'), lebar / 2, 18, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    let yKop = 24;
    if (alamatTpq) {
      doc.text(String(alamatTpq), lebar / 2, yKop, { align: 'center' });
      yKop += 5;
    }
    if (teleponTpq) {
      doc.text(`Telp: ${teleponTpq}`, lebar / 2, yKop, { align: 'center' });
      yKop += 5;
    }
    // Garis pemisah kop (tebal + tipis)
    doc.setLineWidth(0.8);
    doc.line(15, yKop + 1, lebar - 15, yKop + 1);
    doc.setLineWidth(0.25);
    doc.line(15, yKop + 2.5, lebar - 15, yKop + 2.5);

    // Judul + nomor kuitansi + tanggal cetak
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('KUITANSI PEMBAYARAN SPP', lebar / 2, yKop + 12, { align: 'center' });
    doc.setFontSize(10);
    doc.text(`No: ${pembayaran.kode_invoice || pembayaran.id}`, lebar / 2, yKop + 18, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Tanggal Cetak: ${tanggalCetak}`, lebar / 2, yKop + 23.5, { align: 'center' });

    // Tabel rincian pembayaran
    autoTable(doc, {
      body: [
        ['Nama Santri', namaSantri],
        ['Jilid / Kelas', jilid],
        ['Periode SPP', periode],
        ['Tanggal Bayar', tanggalBayar],
        ['Nominal', `Rp ${formatRupiah(nominal)}`],
        ['Terbilang', `${terbilang(nominal)} Rupiah`],
        ['Metode Pembayaran', pembayaran.metode_bayar || '-'],
        ['Status Pembayaran', statusTeks],
        ['Keterangan', pembayaran.keterangan || '-'],
      ],
      startY: yKop + 29,
      margin: { left: 15, right: 15 },
      theme: 'grid',
      styles: { fontSize: 10, cellPadding: 3, lineColor: [180, 180, 180], lineWidth: 0.2 },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 45, fillColor: [240, 253, 244] },
        1: { cellWidth: 'auto' },
      },
    });

    // Area tanda tangan kasir (kanan bawah tabel)
    const yTtd = (doc.lastAutoTable?.finalY || 60) + 12;
    const xTengahTtd = 155;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text('Kasir,', xTengahTtd, yTtd, { align: 'center' });
    doc.setLineWidth(0.3);
    doc.line(xTengahTtd - 25, yTtd + 16, xTengahTtd + 25, yTtd + 16);
    doc.text(auth.user?.nama_lengkap || '-', xTengahTtd, yTtd + 21, { align: 'center' });

    // Catatan kecil + info pencetak di bagian bawah halaman
    const tinggi = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.text('Simpan kuitansi ini sebagai bukti pembayaran', 15, tinggi - 14);
    doc.setFont('helvetica', 'normal');
    doc.text(`Dicetak oleh: ${auth.user?.nama_lengkap || '-'}`, 15, tinggi - 9);

    // Keluarkan PDF sebagai lampiran unduhan
    const arrayBuffer = doc.output('arraybuffer');
    const buffer = Buffer.from(arrayBuffer);
    const namaFile = `Kuitansi-${String(pembayaran.kode_invoice || pembayaran.id).replace(/[^a-zA-Z0-9-_]/g, '')}.pdf`;

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${namaFile}"`,
      },
    });
  } catch (error) {
    console.error('Generate kuitansi error:', error);
    return NextResponse.json({ success: false, pesan: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
