import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { Santri, PembayaranSPP, PembayaranLain, Absensi, BukuPrestasiSantri, Admin } from '@/lib/models';
import sequelize from '@/lib/db';
import { createBackup } from '@/lib/utils';
import { kirimEmailAksiAdmin, getEmailPenerimaPerubahan } from '@/lib/email';
import { requirePermission } from '@/lib/policy-guard';

// Aturan lapangan (bukan gate modul): perubahan status_aktif/status_lulus
// santri hanya untuk jabatan tertentu — aturan bisnis yang lebih ketat
// dari izin modul santri (write).
const ROLE_BISA_KELOLA_STATUS = ['Developer', 'Pimpinan TPQ', 'Sekretaris', 'Bendahara'];
const JENIS_KELAMIN_OPTIONS = ['Laki-laki', 'Perempuan'];

// ALLOWLIST field PUT: hanya field yang BENAR-BENAR ADA di model Santri.js
// yang boleh diupdate. Field di luar daftar (id, created_at, updated_at,
// admin_id, dsb.) DITOLAK sehingga tidak bisa ditimpa dari luar.
const SANTRI_ALLOWED_FIELDS = [
  'no_absen',
  'nik',
  'nama_lengkap',
  'jenis_kelamin',
  'jilid',
  'alamat',
  'nama_wali',
  'no_telp_wali',
  'email_wali',
  'tgl_mendaftar',
  'status_aktif',
  'is_subsidi',
  'tgl_nonaktif',
  'status_lulus',
  'tgl_lulus',
];

// GET - Ambil santri berdasarkan ID (izin modul Data Santri, aksi view)
export async function GET(request, { params }) {
  try {
    // Gate izin modul santri (aksi view)
    const denied = await requirePermission(request, 'santri', 'view');
    if (denied) return denied;

    const { id } = await params;
    
    const santri = await Santri.findByPk(id, {
      include: [{
        model: PembayaranSPP,
        as: 'pembayaran',
        include: [{
          model: Admin,
          as: 'admin',
          attributes: ['nama_lengkap'],
        }],
        order: [['tahun_spp', 'DESC'], ['bulan_spp', 'DESC']],
      }],
    });
    
    if (!santri) {
      return NextResponse.json(
        { success: false, pesan: 'Santri tidak ditemukan' },
        { status: 404 }
      );
    }
    
    return NextResponse.json({
      success: true,
      data: santri,
    });
  } catch (error) {
    console.error('Get santri error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// PUT - Update santri (izin modul Data Santri, aksi write)
export async function PUT(request, { params }) {
  try {
    // Gate izin modul santri (aksi write)
    const denied = await requirePermission(request, 'santri', 'write');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }

    const { id } = await params;
    const body = await request.json();

    // PIN verification
    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    if (!body.pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(body.pin);
    if (!pinValid) return NextResponse.json({ success: false, pesan: 'PIN tidak valid' }, { status: 403 });
    
    const santri = await Santri.findByPk(id);
    if (!santri) {
      return NextResponse.json(
        { success: false, pesan: 'Santri tidak ditemukan' },
        { status: 404 }
      );
    }
    
    const dataSebelum = santri.toJSON();
    const { pin, ...updateData } = body;

    // Tolak field di luar allowlist (mass-assignment protection)
    const fieldDitolak = Object.keys(updateData).filter((k) => !SANTRI_ALLOWED_FIELDS.includes(k));
    if (fieldDitolak.length > 0) {
      return NextResponse.json(
        { success: false, pesan: `Field tidak diizinkan untuk diupdate: ${fieldDitolak.join(', ')}` },
        { status: 400 }
      );
    }

    // Aturan lapangan: Pengajar (meski diberi izin santri write) tetap
    // hanya boleh mengubah jilid santri
    if (auth.user.jabatan === 'Pengajar') {
      const allowedPengajarFields = ['jilid'];
      const attemptedFields = Object.keys(updateData).filter((key) => updateData[key] !== undefined);

      if (attemptedFields.length === 0) {
        return NextResponse.json(
          { success: false, pesan: 'Tidak ada perubahan yang dikirim' },
          { status: 400 }
        );
      }

      const invalidFields = attemptedFields.filter((key) => !allowedPengajarFields.includes(key));
      if (invalidFields.length > 0) {
        return NextResponse.json(
          { success: false, pesan: 'Pengajar hanya dapat mengubah jilid santri' },
          { status: 403 }
        );
      }
    }

    // Handle perubahan status_aktif
    if (updateData.status_aktif !== undefined) {
      if (!ROLE_BISA_KELOLA_STATUS.includes(auth.user.jabatan)) {
        return NextResponse.json(
          { success: false, pesan: 'Tidak memiliki akses untuk ubah status santri' },
          { status: 403 }
        );
      }

      if (Boolean(updateData.status_aktif) === false) {
        updateData.tgl_nonaktif = new Date().toISOString().split('T')[0];
      } else {
        updateData.tgl_nonaktif = null;
      }
    }

    // Handle perubahan status_lulus
    if (updateData.status_lulus !== undefined) {
      if (!ROLE_BISA_KELOLA_STATUS.includes(auth.user.jabatan)) {
        return NextResponse.json(
          { success: false, pesan: 'Tidak memiliki akses untuk ubah status lulus santri' },
          { status: 403 }
        );
      }

      if (Boolean(updateData.status_lulus) === true) {
        updateData.tgl_lulus = updateData.tgl_lulus || new Date().toISOString().split('T')[0];
        // Santri lulus otomatis nonaktif dari SPP
        updateData.status_aktif = false;
        updateData.tgl_nonaktif = updateData.tgl_lulus;
      } else {
        updateData.tgl_lulus = null;
      }
    }

    // Normalisasi no_absen
    if ('no_absen' in updateData) {
      updateData.no_absen = updateData.no_absen ? parseInt(updateData.no_absen) : null;
    }

    if ('jenis_kelamin' in updateData && updateData.jenis_kelamin) {
      if (!JENIS_KELAMIN_OPTIONS.includes(updateData.jenis_kelamin)) {
        return NextResponse.json(
          { success: false, pesan: 'Jenis kelamin tidak valid' },
          { status: 400 }
        );
      }
    }

    await santri.update(updateData);
    
    // Backup
    await createBackup('Update Santri', 'santri', dataSebelum, santri.toJSON(), auth.user.id);
    
    // Kirim salinan ke Pimpinan TPQ & Sekretaris
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      const aksiLabel = updateData.status_lulus ? 'Santri Ditandai Lulus' : 'Update Data Santri';
      const deskripsiLabel = updateData.status_lulus
        ? `Santri ${santri.nama_lengkap} ditandai sebagai LULUS`
        : `Data santri ${santri.nama_lengkap} diperbarui`;
      await kirimEmailAksiAdmin({
        aksi: aksiLabel,
        deskripsi: deskripsiLabel,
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
      pesan: updateData.status_lulus ? 'Santri berhasil ditandai lulus' : 'Santri berhasil diupdate',
      data: santri,
    });
  } catch (error) {
    console.error('Update santri error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}

// DELETE - Hapus santri permanen dengan PIN (izin modul Data Santri, aksi delete)
export async function DELETE(request, { params }) {
  try {
    // Gate izin modul santri (aksi delete)
    const denied = await requirePermission(request, 'santri', 'delete');
    if (denied) return denied;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, pesan: auth.error },
        { status: 401 }
      );
    }
    
    const { id } = await params;
    const { pin } = await request.json();
    
    // Verifikasi PIN via bcrypt
    const admin = await Admin.findByPk(auth.user.id);
    if (!admin) return NextResponse.json({ success: false, pesan: 'Admin tidak ditemukan' }, { status: 404 });
    if (!pin) return NextResponse.json({ success: false, pesan: 'PIN wajib diisi' }, { status: 400 });
    const pinValid = await admin.validPin(pin);
    if (!pinValid) {
      return NextResponse.json(
        { success: false, pesan: 'PIN tidak valid' },
        { status: 403 }
      );
    }
    
    const santri = await Santri.findByPk(id);
    if (!santri) {
      return NextResponse.json(
        { success: false, pesan: 'Santri tidak ditemukan' },
        { status: 404 }
      );
    }

    const dataSebelum = santri.toJSON();

    // Transaksi tunggal: blokir penghapusan bila masih ada riwayat pembayaran,
    // lalu hapus data anak (prestasi, absensi) + santri secara atomik.
    let diblokirKarenaPembayaran = false;

    await sequelize.transaction(async (t) => {
      // Cegah penghapusan santri yang masih punya riwayat pembayaran
      // (pembayaran_spp & pembayaran_lain) agar riwayat keuangan tetap utuh.
      // Catatan: infak_sedekah tidak terkait santri (tidak punya santri_id).
      const [jumlahSpp, jumlahLain] = await Promise.all([
        PembayaranSPP.count({ where: { santri_id: santri.id }, transaction: t }),
        PembayaranLain.count({ where: { santri_id: santri.id }, transaction: t }),
      ]);

      if (jumlahSpp > 0 || jumlahLain > 0) {
        diblokirKarenaPembayaran = true;
        return; // transaksi kosong (tidak ada yang dihapus)
      }

      // Hapus data anak dalam transaksi yang sama.
      // Pembayaran sengaja TIDAK ikut dihapus — dicegah lewat blok di atas.
      await BukuPrestasiSantri.destroy({ where: { santri_id: santri.id }, transaction: t });
      await Absensi.destroy({ where: { santri_id: santri.id }, transaction: t });
      await santri.destroy({ transaction: t });
    });

    if (diblokirKarenaPembayaran) {
      return NextResponse.json(
        {
          success: false,
          pesan: 'Santri masih memiliki riwayat pembayaran. Gunakan fitur "Luluskan" (status lulus) agar riwayat keuangan tetap utuh.',
        },
        { status: 400 }
      );
    }
    
    // Backup
    await createBackup('Hapus Santri', 'santri', dataSebelum, null, auth.user.id);
    
    // Kirim salinan ke Pimpinan TPQ & Sekretaris
    try {
      const emailTujuan = await getEmailPenerimaPerubahan(auth.user.id);
      await kirimEmailAksiAdmin({
        aksi: 'Santri Dihapus',
        deskripsi: `Santri ${dataSebelum.nama_lengkap} (${dataSebelum.nik}) telah dihapus permanen`,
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
      pesan: 'Santri berhasil dihapus permanen',
    });
  } catch (error) {
    console.error('Delete santri error:', error);
    return NextResponse.json(
      { success: false, pesan: 'Terjadi kesalahan server' },
      { status: 500 }
    );
  }
}
