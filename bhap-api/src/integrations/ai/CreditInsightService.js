import { abstractMethod } from '../../utils/abstractMethod.js';

/**
 * Lapisan penjelasan/naratif di ATAS skor kredit yang sudah dihitung
 * deterministik oleh rules/creditScoring.js.
 *
 * PENTING: kontrak ini tidak pernah menghasilkan angka skor, risk tier, atau
 * keputusan APPROVE/REJECT -- hanya menerjemahkan hasil yang SUDAH ada
 * menjadi teks untuk dibaca atau diedit staf. scoreApplication() tetap
 * satu-satunya sumber kebenaran untuk angka; implementasi kontrak ini (model
 * bahasa apa pun) hanya menerima breakdown yang sudah jadi sebagai masukan,
 * tidak pernah diminta menghitung ulang.
 *
 * Alasan dipisah dari DocumentExtractionService meski implementasinya sama-
 * sama bisa memakai Gemini: tanggung jawabnya beda (menerjemahkan angka yang
 * sudah pasti, bukan membaca field baru dari berkas), dan supaya salah satu
 * bisa dimatikan/diganti tanpa menyentuh yang lain.
 */
class CreditInsightService {
  /**
   * @param {{ application: object, score: { score: number, riskTier: string, breakdown: object } }} input
   * @returns {Promise<{ narrative: string }>}
   */
  async explainScore(input) {
    abstractMethod('CreditInsightService', 'explainScore');
  }

  /**
   * @param {{
   *   application: object,
   *   score: { score: number, riskTier: string, breakdown: object },
   *   action: 'APPROVE'|'REJECT'|'REQUEST_REVISION'
   * }} input
   * @returns {Promise<{ draftNotes: string }>}
   */
  async draftDecisionNotes(input) {
    abstractMethod('CreditInsightService', 'draftDecisionNotes');
  }
}

export default CreditInsightService;
