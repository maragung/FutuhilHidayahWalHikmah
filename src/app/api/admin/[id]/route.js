import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import Admin from '@/lib/models/Admin';
import Role from '@/lib/models/Role';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';
import { can } from '@/lib/policy';

// Level role dari tabel roles — makin kecil makin tinggi kedudukannya
// (0=Developer, 1=Pimpinan TPQ, dst.). Jabatan tanpa baris roles
// (mis. jabatan lama) dianggap paling rendah (99) agar tidak bisa
// dipakai untuk melewati hierarki.
async function getRoleLevel(jabatan) {
  if (!jabatan) return 99;
  const role = await Role.findOne({ where: { nama_role: jabatan } });
  return role?.level ?? 99;
}

// DELETE - Hapus admin (izin modul Kelola Admin, aksi delete)
export async function DELETE(request, { params }) {
  try {
    // Gate izin modul kelola_admin (aksi delete)
    const denied = await requirePermission(request, 'kelola_admin', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const { id } = await params;

    // Tidak bisa hapus diri sendiri
    if (parseInt(id) === auth.user.id) {
      return NextResponse.json(
        { success: false, pesan: 'Tidak dapat menghapus akun sendiri' },
        { status: 400 }
      );
    }

    // Verifikasi PIN
    let body = {};
    try { body = await request.json(); } catch { /* tanpa body */ }
    const currentAdmin = await Admin.findByPk(auth.user.id);
    if (!currentAdmin) return NextResponse.json({ success: false, pesan: 'Admin pelaku tidak ditemukan' }, { status: 404 });
    if (!body.pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await currentAdmin.validPin(body.pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });

    const admin = await Admin.findByPk(id);
    if (!admin) {
      return NextResponse.json(
        { success: false, pesan: 'Admin tidak ditemukan' },
        { status: 404 }
      );
    }

    // Hierarki level (dari tabel roles): akun dengan role lebih tinggi
    // (level lebih kecil) hanya boleh dihapus oleh role setingkat atau
    // lebih tinggi — mis. akun Developer (0) hanya oleh sesama Developer,
    // bukan oleh Pimpinan TPQ (1).
    const [levelPelaku, levelTarget] = await Promise.all([
      getRoleLevel(auth.user.jabatan),
      getRoleLevel(admin.jabatan),
    ]);
    if (levelTarget < levelPelaku) {
      return NextResponse.json(
        { success: false, pesan: 'Tidak dapat menghapus akun dengan role lebih tinggi dari jabatan Anda' },
        { status: 403 }
      );
    }

    const dataSebelum = admin.toJSON();

    // Soft delete
    await admin.update({ is_active: false });

    // Backup
    await createBackup('Hapus Admin', 'admins', dataSebelum, null, auth.user.id);

    // Kirim salinan ke semua admin
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Admin Dinonaktifkan',
        deskripsi: `Admin ${dataSebelum.nama_lengkap} (${dataSebelum.jabatan}) telah dinonaktifkan`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({
      success: true,
      pesan: 'Admin berhasil dihapus',
    });
  } catch (error) {
    console.error('Delete admin error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// PUT - Update admin (akun sendiri bebas; akun orang lain butuh
// izin modul Kelola Admin aksi write)
export async function PUT(request, { params }) {
  try {

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const { id } = await params;
    const body = await request.json();
    const targetSelf = parseInt(id) === auth.user.id;

    // Admin biasa hanya bisa update diri sendiri — mengubah akun orang
    // lain butuh izin modul Kelola Admin (aksi write)
    if (!targetSelf) {
      const denied = await requirePermission(request, 'kelola_admin', 'write');
      if (denied) return denied;
    }

    const admin = await Admin.findByPk(id);
    if (!admin) {
      return NextResponse.json(
        { success: false, pesan: 'Admin tidak ditemukan' },
        { status: 404 }
      );
    }

    // Hierarki level (dari tabel roles): akun dengan role lebih tinggi
    // (level lebih kecil) hanya boleh diubah oleh role setingkat atau
    // lebih tinggi — mis. akun Developer (0) hanya oleh sesama Developer,
    // bukan oleh Pimpinan TPQ (1).
    const [levelPelaku, levelTarget] = await Promise.all([
      getRoleLevel(auth.user.jabatan),
      getRoleLevel(admin.jabatan),
    ]);
    if (!targetSelf && levelTarget < levelPelaku) {
      return NextResponse.json(
        { success: false, pesan: 'Tidak dapat mengubah akun dengan role lebih tinggi dari jabatan Anda' },
        { status: 403 }
      );
    }

    const ubahFieldSensitif =
      body.jabatan !== undefined || body.is_active !== undefined || body.akses !== undefined;

    // Field sensitif (jabatan/is_active/akses) akun ORANG LAIN hanya boleh
    // diubah bila pelaku lebih tinggi dari target, atau pelaku berada di
    // level tertinggi (Developer, level 0) yang boleh mengelola sesama
    // level atas — Pimpinan TPQ TIDAK boleh mengubah izin/jabatan sesama
    // Pimpinan TPQ maupun Developer.
    if (
      !targetSelf &&
      ubahFieldSensitif &&
      !(levelPelaku < levelTarget || levelPelaku === 0)
    ) {
      return NextResponse.json(
        { success: false, pesan: 'Tidak dapat mengubah izin/jabatan/status admin yang setingkat atau lebih tinggi dari Anda' },
        { status: 403 }
      );
    }

    // Promosi jabatan: jabatan baru tidak boleh lebih tinggi dari pelaku
    // (level baru >= level pelaku). Berlaku juga untuk akun sendiri agar
    // tidak ada self-promotion melewati hierarki.
    if (body.jabatan !== undefined && body.jabatan !== admin.jabatan) {
      const levelJabatanBaru = await getRoleLevel(body.jabatan);
      if (levelJabatanBaru < levelPelaku) {
        return NextResponse.json(
          { success: false, pesan: 'Tidak dapat memberikan jabatan yang lebih tinggi dari jabatan Anda' },
          { status: 403 }
        );
      }
    }

    // Perubahan akses / jabatan / is_active oleh admin berizin Kelola Admin
    // WAJIB verifikasi PIN si PELAKU (bukan PIN target) — mengikuti pola
    // verify_pin yang sudah dipakai untuk perubahan password di bawah
    const bolehKelolaAdmin = can(auth.user?.akses ?? null, 'kelola_admin', 'write', auth.user?.jabatan ?? null);
    if (
      bolehKelolaAdmin &&
      (body.jabatan !== undefined || body.is_active !== undefined || body.akses !== undefined)
    ) {
      const actingAdmin = await Admin.findByPk(auth.user.id);
      if (!actingAdmin) {
        return NextResponse.json({ success: false, pesan: 'Admin pelaku tidak ditemukan' }, { status: 404 });
      }
      if (!body.verify_pin) {
        return NextResponse.json(
          { success: false, pesan: 'PIN wajib diisi untuk mengubah akses/jabatan/status admin' },
          { status: 400 }
        );
      }
      const pinValid = await actingAdmin.validPin(body.verify_pin);
      if (!pinValid) {
        return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });
      }
    }

    const dataSebelum = admin.toJSON();

    // Field yang bisa diupdate
    // (PIN target TIDAK bisa diubah lewat sini — gunakan /api/admin/pin milik masing-masing akun)
    const allowedFields = ['nama_lengkap', 'email', 'username', 'terima_email_perubahan'];
    if (bolehKelolaAdmin) {
      allowedFields.push('jabatan', 'is_active', 'akses');
    }

    const updateData = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        if (field === 'terima_email_perubahan') {
          updateData[field] = Boolean(body[field]);
        } else if (field === 'username') {
          const normalized = String(body[field] || '').trim().toLowerCase();
          if (!normalized || normalized.length < 3) {
            return NextResponse.json({ success: false, pesan: 'Username minimal 3 karakter' }, { status: 400 });
          }
          const duplicate = await Admin.findOne({ where: { username: normalized } });
          if (duplicate && duplicate.id !== admin.id) {
            return NextResponse.json({ success: false, pesan: 'Username sudah digunakan' }, { status: 400 });
          }
          updateData[field] = normalized;
        } else {
          updateData[field] = body[field];
        }
      }
    }

    // Update password jika ada — wajib verify PIN terlebih dahulu
    if (body.password) {
      const actingAdmin = await Admin.findByPk(auth.user.id) || (auth.user.email ? await Admin.findOne({ where: { email: auth.user.email } }) : null);
      if (!actingAdmin) {
        return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
      }
      const pinCheck = body.verify_pin;
      if (!pinCheck) {
        return NextResponse.json({ success: false, pesan: 'PIN wajib diisi untuk mengubah password' }, { status: 400 });
      }
      const pinValid = await actingAdmin.validPin(pinCheck);
      if (!pinValid) {
        return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });
      }
      if (body.password.length < 6) {
        return NextResponse.json({ success: false, pesan: 'Password minimal 6 karakter' }, { status: 400 });
      }
      updateData.password = body.password;
    }

    await admin.update(updateData);

    // Backup
    await createBackup('Update Admin', 'admins', dataSebelum, admin.toJSON(), auth.user.id);

    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Update Admin',
        deskripsi: `Data admin ${admin.nama_lengkap} diperbarui`,
        detail: '',
        adminNama: auth.user.nama_lengkap,
        adminJabatan: auth.user.jabatan,
        emailTujuan,
      });
    } catch (emailErr) {
      console.error('Gagal kirim email salinan:', emailErr);
    }

    return NextResponse.json({
      success: true,
      pesan: 'Admin berhasil diupdate',
      data: {
        id: admin.id,
        username: admin.username,
        nama_lengkap: admin.nama_lengkap,
        jabatan: admin.jabatan,
        email: admin.email,
        terima_email_perubahan: admin.terima_email_perubahan,
      },
    });
  } catch (error) {
    console.error('Update admin error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
