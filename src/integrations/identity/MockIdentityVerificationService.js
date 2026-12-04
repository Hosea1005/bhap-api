import IdentityVerificationService from './IdentityVerificationService.js';
import { delay } from '../../utils/delay.js';

const SIMULATED_LATENCY_MS = 3000;

/**
 * Pengganti HttpIdentityVerificationService untuk demo/testing selama belum
 * ada kontrak dengan vendor e-KYC sungguhan (lihat README bagian
 * "Verifikasi identitas (Dukcapil)"). Tidak memanggil jaringan sama sekali --
 * hanya menunggu ~3 detik (SIMULATED_LATENCY_MS) supaya terasa seperti
 * sedang mengecek ke Dukcapil, lalu membalas data dummy sesuai
 * EKYC_MOCK_SCENARIO (lihat env.js & .env.example):
 *
 *   - 'match'     (default) -- NIK "ditemukan", nama & tanggal lahir SAMA
 *                  dengan yang diajukan nasabah -> VerifyIdentity akan
 *                  menyimpulkan MATCH.
 *   - 'mismatch'  -- NIK "ditemukan", tapi nama Dukcapil beda dari nama
 *                  akun -> VerifyIdentity akan menyimpulkan REVIEW_NEEDED.
 *   - 'not_found' -- NIK "tidak ditemukan" sama sekali -> REVIEW_NEEDED.
 *
 * Aktif otomatis kalau EKYC_PROVIDER=mock (lihat container.js) -- tidak
 * butuh EKYC_BASE_URL/EKYC_API_KEY sama sekali.
 */
class MockIdentityVerificationService extends IdentityVerificationService {
  /** @param {{ scenario: 'match'|'mismatch'|'not_found' }} config */
  constructor({ scenario }) {
    super();
    this.scenario = scenario;
  }

  async verifyNik({ nik, name, birthDate }) {
    await delay(SIMULATED_LATENCY_MS);

    if (this.scenario === 'not_found') {
      return { found: false, name: null, birthDate: null };
    }

    if (this.scenario === 'mismatch') {
      return {
        found: true,
        name: 'NAMA TIDAK COCOK (dummy)',
        birthDate: '1990-01-01',
      };
    }

    // 'match': mengembalikan apa yang diajukan nasabah apa adanya, supaya
    // skenario demo defaultnya "lancar" -- NIK ditemukan dan semuanya cocok.
    return { found: true, name, birthDate };
  }
}

export default MockIdentityVerificationService;
