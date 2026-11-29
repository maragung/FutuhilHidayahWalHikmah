import { NextResponse } from 'next/server';
import sequelize from '@/lib/db';
import { reconcile } from '@/lib/reconcile';

// ============================================================
// Cron: pemeriksaan rutin integritas database & kas.
//
// Proteksi:
//  - Bila CRON_SECRET kosong → endpoint dianggap tidak aktif (404).
//  - Header 'x-cron-secret' ATAU 'Authorization: Bearer <secret>'
//    harus sama dengan CRON_SECRET.
//
// Pemeriksaan:
//  1. reconcile() → integritas ledger kas vs tabel transaksi.
//  2. Duplikat SPP per periode (santri+tahun+bulan) via GROUP BY HAVING.
//  3. Pembayaran SPP yatim (santri_id tidak ada di tabel santri).
//
// Endpoint ini TIDAK PERNAH throw — semua kegagalan dikembalikan
// sebagai response JSON.
// ============================================================
export async function GET(request) {
  try {
    // Cron tidak dikonfigurasi → seolah-olah endpoint tidak ada
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      return NextResponse.json({ success: false, pesan: 'Endpoint tidak ditemukan' }, { status: 404 });
    }

    // Proteksi secret via header khusus atau Bearer token
    const headerSecret = request.headers.get('x-cron-secret');
    const authHeader = request.headers.get('authorization') || '';
    const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
    if (headerSecret !== secret && bearerSecret !== secret) {
      return NextResponse.json({ success: false, pesan: 'Unauthorized' }, { status: 401 });
    }

    // 1. Rekonsiliasi kas (read-only)
    const hasilReconcile = await reconcile();

    // 2. Duplikat pembayaran SPP per periode (seharusnya dicegah unique constraint)
    let duplikatSPP = [];
    try {
      duplikatSPP = await sequelize.query(
        `SELECT santri_id, tahun_spp, bulan_spp, COUNT(*) AS jumlah
         FROM pembayaran_spp
         GROUP BY santri_id, tahun_spp, bulan_spp
         HAVING COUNT(*) > 1`,
        { type: sequelize.QueryTypes.SELECT }
      );
    } catch (error) {
      console.error('[CRON DB-CHECK] Gagal cek duplikat SPP:', error.message);
    }

    // 3. Pembayaran SPP yatim (santri_id tidak ditemukan di tabel santri)
    let orphanPembayaran = [];
    try {
      orphanPembayaran = await sequelize.query(
        `SELECT p.id, p.kode_invoice, p.santri_id
         FROM pembayaran_spp p
         LEFT JOIN santri s ON s.id = p.santri_id
         WHERE s.id IS NULL`,
        { type: sequelize.QueryTypes.SELECT }
      );
    } catch (error) {
      console.error('[CRON DB-CHECK] Gagal cek orphan pembayaran:', error.message);
    }

    return NextResponse.json({
      success: true,
      hasil: {
        reconcile: hasilReconcile,
        duplikatSPP,
        orphanPembayaran,
      },
    });
  } catch (error) {
    // Jangan pernah throw dari endpoint cron
    console.error('[CRON DB-CHECK] Error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
