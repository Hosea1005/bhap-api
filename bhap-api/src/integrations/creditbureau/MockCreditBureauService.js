import CreditBureauService from './CreditBureauService.js';
import { delay } from '../../utils/delay.js';

const SIMULATED_LATENCY_MS = 3000;

/**
 * Pengganti HttpCreditBureauService untuk demo/testing selama belum ada
 * kontrak dengan biro kredit sungguhan (lihat README bagian "Cek riwayat
 * kredit (SLIK/biro kredit)"). Tidak memanggil jaringan sama sekali -- hanya
 * menunggu ~3 detik (SIMULATED_LATENCY_MS) supaya terasa seperti sedang
 * mengecek ke biro kredit, lalu membalas data dummy sesuai
 * SLIK_OJK_MOCK_SCENARIO (lihat env.js & .env.example):
 *
 *   - 'clean'    (default) -- tidak ada fasilitas aktif, kolektibilitas
 *                 terbaik (1/Lancar) -> CheckCreditBureau akan menyimpulkan
 *                 MATCH.
 *   - 'bad_debt' -- kolektibilitas terburuk 5/Macet dan ada tunggakan aktif
 *                 -> CheckCreditBureau akan menyimpulkan REVIEW_NEEDED.
 *
 * Aktif otomatis kalau SLIK_OJK_PROVIDER=mock (lihat container.js) --
 * tidak butuh SLIK_OJK_BASE_URL/SLIK_OJK_API_KEY sama sekali.
 */
class MockCreditBureauService extends CreditBureauService {
  /** @param {{ scenario: 'clean'|'bad_debt' }} config */
  constructor({ scenario }) {
    super();
    this.scenario = scenario;
  }

  async checkDebtor() {
    await delay(SIMULATED_LATENCY_MS);

    const asOfDate = new Date().toISOString().slice(0, 10);

    if (this.scenario === 'bad_debt') {
      return {
        hasActiveBadDebt: true,
        worstCollectibility: 5,
        activeFacilitiesCount: 2,
        asOfDate,
      };
    }

    // 'clean': skenario demo defaultnya "lancar" -- tidak ada riwayat
    // bermasalah sama sekali.
    return {
      hasActiveBadDebt: false,
      worstCollectibility: 1,
      activeFacilitiesCount: 0,
      asOfDate,
    };
  }
}

export default MockCreditBureauService;
