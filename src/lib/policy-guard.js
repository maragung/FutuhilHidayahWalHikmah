// ============================================================
// Guard izin SERVER-ONLY untuk route handler API.
//
// FILE INI JANGAN DIIMPOR DARI KOMPONEN CLIENT —
// ia menyeret model DB (mysql2/sequelize) ke bundel browser.
// Komponen client cukup memakai konstanta & can() murni
// dari '@/lib/policy'.
//
// Pemakaian di route:
//   import { requirePermission } from '@/lib/policy-guard';
//   const denied = await requirePermission(request, 'pengeluaran', 'write');
//   if (denied) return denied;
//   // ...lanjut handler...
// ============================================================

import { verifyAuth } from '@/lib/auth';
import { NextResponse } from 'next/server';
import { can, MODULE_LABELS, ACTIONS } from '@/lib/policy';

/**
 * Guard izin untuk route handler (server-only).
 *
 * Mengembalikan:
 *   - NextResponse 401 bila token tidak valid/tidak ada,
 *   - NextResponse 403 bila tidak memiliki izin,
 *   - null bila lolos (handler lanjut).
 */
export async function requirePermission(request, modul, aksi = ACTIONS.VIEW) {
  const auth = await verifyAuth(request);
  if (!auth.success) {
    return NextResponse.json(
      { success: false, pesan: auth.error },
      { status: 401 }
    );
  }

  const akses = auth.user?.akses ?? null;
  const jabatan = auth.user?.jabatan ?? null;

  if (!can(akses, modul, aksi, jabatan)) {
    const labelModul = MODULE_LABELS[modul] || modul;
    return NextResponse.json(
      { success: false, pesan: `Anda tidak memiliki akses ${aksi} pada modul ${labelModul}` },
      { status: 403 }
    );
  }

  // Lolos — tidak ada response penolakan
  return null;
}
