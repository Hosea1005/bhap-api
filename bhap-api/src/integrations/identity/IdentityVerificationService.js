import { abstractMethod } from '../../utils/abstractMethod.js';

/**
 * Verifikasi NIK ke Dukcapil lewat vendor e-KYC berlisensi (Verihubs, Privy,
 * VIDA, Didit, dll -- vendor punya PKS resmi dengan Dukcapil/Kemendagri dan
 * menjual aksesnya sebagai layanan). Lihat README bagian "Verifikasi
 * identitas (Dukcapil)" untuk kenapa ini tidak sekadar isi API key seperti
 * Gemini/Supabase -- butuh kontrak komersial dengan salah satu vendor
 * tersebut dulu, baru implementasi kontrak ini (src/integrations/identity/)
 * disambungkan ke API vendor yang dipilih.
 *
 * Tabel gry_app_users/gry_applications tidak punya kolom NIK (lihat
 * sql/01-ddl.sql), jadi NIK yang diverifikasi diterima lewat body request,
 * bukan dibaca dari kolom tersimpan -- lihat compliance.schemas.js.
 */
class IdentityVerificationService {
  /**
   * @param {{ nik: string, name: string, birthDate?: string|null }} input
   * @returns {Promise<{ found: boolean, name: string|null, birthDate: string|null }>}
   */
  async verifyNik(input) {
    abstractMethod('IdentityVerificationService', 'verifyNik');
  }
}

export default IdentityVerificationService;
