import { abstractMethod } from '../../utils/abstractMethod.js';

/**
 * Cek riwayat kredit debitur ke biro kredit berlisensi.
 *
 * PENTING: ini BUKAN akses langsung ke SLIK OJK. SLIK (Sistem Layanan
 * Informasi Keuangan) hanya bisa diakses langsung sebagai Pelapor (Lembaga
 * Jasa Keuangan terdaftar OJK, lihat POJK 18/2017 & perubahannya) -- itu
 * proses registrasi legal/regulasi, bukan tugas coding. Kontrak ini dirancang
 * untuk provider yang realistis dipakai sebelum/tanpa status Pelapor: biro
 * kredit berlisensi seperti Pefindo Biro Kredit, atau agregator yang sudah
 * menjadi Pelapor dan menjual aksesnya kembali. Lihat README bagian "Cek
 * riwayat kredit (SLIK/biro kredit)".
 *
 * Tabel gry_app_users/gry_applications tidak punya kolom NIK (lihat
 * sql/01-ddl.sql), jadi NIK yang dicek diterima lewat body request, bukan
 * dibaca dari kolom tersimpan -- lihat compliance.schemas.js.
 */
class CreditBureauService {
  /**
   * @param {{ nik: string, name: string, birthDate?: string|null }} input
   * @returns {Promise<{
   *   hasActiveBadDebt: boolean,
   *   worstCollectibility: number|null,
   *   activeFacilitiesCount: number,
   *   asOfDate: string|null
   * }>}
   */
  async checkDebtor(input) {
    abstractMethod('CreditBureauService', 'checkDebtor');
  }
}

export default CreditBureauService;
