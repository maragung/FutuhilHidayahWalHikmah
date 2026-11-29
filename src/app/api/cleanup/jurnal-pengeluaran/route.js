import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Admin, JurnalKas, Log } from '@/lib/models';
import sequelize from '@/lib/db';
import { Op } from 'sequelize';
import { requirePermission } from '@/lib/policy-guard';
import { createBackup } from '@/lib/utils';
import { reverseLegacyEntry, LEGACY_SOURCE_TABLE, ENTRY_TYPES } from '@/lib/ledger';

// ============================================================
// Cleanup jurnal penyesuaian LEGACY (pra-ledger) pengeluaran.
//
// Baris target ditulis alur edit pengeluaran lama yang buggy
// (referensi 'ADJ-<kode>' + keterangan 'Penyesuaian pengeluaran').
// Baris era-ledger memakai referensi 'ADJUSTMENT-<tabel>-<id>'
// sehingga TIDAK terkena filter 'ADJ-%' di bawah.
//
// PRINSIP: baris jurnal TIDAK PERNAH dihapus (menghapus baris akan
// memutus rantai saldo_berjalan). Sebagai gantinya, tiap baris legacy
// dibalikkan dengan entri REVERSAL via ledger (jenis berlawanan,
// nominal sama → efek saldo bersih nol, rantai tetap utuh).
// ============================================================

// Filter baris legacy yang akan dinetralkan
const LEGACY_ADJ_WHERE = {
  referensi_kode: {
    [Op.like]: 'ADJ-%',
  },
  keterangan: {
    [Op.like]: '%Penyesuaian pengeluaran%',
  },
};

/**
 * Cek baris legacy mana yang SUDAH dinetralkan sebelumnya (sudah punya
 * entri REVERSAL penanda sumber virtual 'legacy_jurnal').
 * Mengembalikan Set berisi id jurnal legacy tersebut — dipakai supaya
 * cleanup idempoten (tidak membalikkan baris yang sama dua kali).
 */
async function cariSudahDinetralkan(t, ids) {
  if (!ids || ids.length === 0) return new Set();
  const rows = await JurnalKas.findAll({
    where: {
      source_table: LEGACY_SOURCE_TABLE,
      source_id: { [Op.in]: ids },
      entry_type: ENTRY_TYPES.REVERSAL,
    },
    attributes: ['source_id'],
    ...(t ? { transaction: t } : {}),
    raw: true,
  });
  return new Set(rows.map((r) => Number(r.source_id)));
}

export async function POST(request) {
  let t;
  try {
    // SATU-SATUNYA gate izin: modul cleanup_jurnal (aksi write) sesuai
    // matriks izin — siapa yang boleh mengaksesnya diatur oleh policy,
    // bukan hardcode jabatan.
    const denied = await requirePermission(request, 'cleanup_jurnal', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, pesan: auth.error }, { status: 401 });
    }

    const body = await request.json();
    const pin = body?.pin;

    if (!pin) {
      return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    }

    // Verifikasi PIN (konfirmasi tambahan untuk aksi sensitif)
    const admin = await Admin.findByPk(auth.user.id);
    if (!admin || !(await admin.validPin(pin))) {
      return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });
    }

    t = await sequelize.transaction();

    // Ambil SEMUA jurnal penyesuaian legacy terkait pengeluaran (termasuk
    // yang orphaned). Dikunci (FOR UPDATE) supaya cleanup paralel terserialisasi:
    // transaksi kedua akan menunggu commit transaksi pertama, lalu melihat
    // penanda REVERSAL-nya dan melewati baris yang sama.
    const adjJurnals = await JurnalKas.findAll({
      where: LEGACY_ADJ_WHERE,
      transaction: t,
      lock: t.LOCK.UPDATE,
      order: [['id', 'ASC']],
    });

    // Lewati baris yang sudah dinetralkan sebelumnya (idempoten)
    const sudahDinetralkan = await cariSudahDinetralkan(t, adjJurnals.map((j) => j.id));
    const pending = adjJurnals.filter((j) => !sudahDinetralkan.has(j.id));

    if (pending.length === 0) {
      await t.commit();
      return NextResponse.json({
        success: true,
        pesan:
          adjJurnals.length > 0
            ? 'Semua jurnal penyesuaian sudah dinetralkan sebelumnya'
            : 'Tidak ada jurnal penyesuaian yang perlu dinetralkan',
        reversal_count: 0,
        skipped_count: adjJurnals.length,
      });
    }

    // Netralkan tiap baris legacy via ledger: entri REVERSAL berlawanan
    // (saldo bersih nol, rantai jurnal utuh, saldo_berjalan dihitung
    // ledger — tidak ada perhitungan manual di sini).
    const reversalEntries = [];
    for (const jurnal of pending) {
      reversalEntries.push(
        await reverseLegacyEntry(t, {
          legacyJurnal: jurnal,
          keterangan: 'Cleanup jurnal penyesuaian pengeluaran',
          adminId: auth.user.id,
        })
      );
    }

    // Snapshot backup SEKALI untuk seluruh batch: data_sebelum = baris
    // legacy yang dinetralkan, data_sesudah = entri REVERSAL yang dibuat
    // (jejak audit lengkap — baris aslinya tidak dihapus).
    try {
      await createBackup(
        'Cleanup Jurnal Pengeluaran',
        'jurnal_kas',
        pending.map((j) => j.toJSON()),
        reversalEntries.map((j) => j.toJSON()),
        auth.user.id
      );
    } catch (backupErr) {
      console.error('[CLEANUP] Gagal membuat snapshot backup:', backupErr);
    }

    // Audit log pembersihan (atomik dengan transaksi)
    try {
      await Log.create(
        {
          level: 'INFO',
          context: 'CLEANUP_JURNAL',
          message: `[${auth.user.username}] Cleanup: menetralkan ${reversalEntries.length} jurnal penyesuaian legacy via entri REVERSAL`,
          detail: JSON.stringify({
            jumlah_dinetralkan: reversalEntries.length,
            jumlah_dilewati: adjJurnals.length - pending.length,
            ids_legacy: pending.map((j) => j.id),
            ids_reversal: reversalEntries.map((j) => j.id),
          }),
        },
        { transaction: t }
      );
    } catch (logErr) {
      console.error('[CLEANUP] Gagal mencatat log CLEANUP_JURNAL:', logErr);
    }

    await t.commit();

    console.log(
      `[CLEANUP] Posted ${reversalEntries.length} REVERSAL (saldo bersih nol, tidak ada baris dihapus)`
    );

    return NextResponse.json({
      success: true,
      pesan: `Berhasil menetralkan ${reversalEntries.length} jurnal penyesuaian (entri REVERSAL, saldo bersih nol, tanpa menghapus baris)`,
      reversal_count: reversalEntries.length,
      skipped_count: adjJurnals.length - pending.length,
      reversed_ids: reversalEntries.map((j) => j.id),
      legacy_ids: pending.map((j) => j.id),
    });

  } catch (error) {
    console.error('[CLEANUP] Error:', error);
    if (t) await t.rollback();
    return NextResponse.json({
      success: false,
      pesan: 'Terjadi kesalahan server: ' + (error.message || 'Unknown error')
    }, { status: 500 });
  }
}

export async function GET(request) {
  try {
    // SATU-SATUNYA gate izin: modul cleanup_jurnal (aksi view) sesuai matriks izin
    const denied = await requirePermission(request, 'cleanup_jurnal', 'view');
    if (denied) return denied;

    // Preview SEMUA jurnal penyesuaian legacy terkait pengeluaran (termasuk
    // orphaned), lalu sembunyikan yang sudah dinetralkan sebelumnya
    const adjJurnals = await JurnalKas.findAll({
      where: LEGACY_ADJ_WHERE,
      order: [['id', 'ASC']],
      raw: true,
    });

    const sudahDinetralkan = await cariSudahDinetralkan(null, adjJurnals.map((j) => j.id));
    const pending = adjJurnals.filter((j) => !sudahDinetralkan.has(j.id));

    return NextResponse.json({
      success: true,
      preview: pending,
      count: pending.length,
      neutralized_count: adjJurnals.length - pending.length,
    });

  } catch (error) {
    console.error('[CLEANUP PREVIEW] Error:', error);
    return NextResponse.json({
      success: false,
      pesan: 'Terjadi kesalahan server: ' + (error.message || 'Unknown error')
    }, { status: 500 });
  }
}
