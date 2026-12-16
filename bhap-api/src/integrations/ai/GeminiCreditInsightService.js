import { GoogleGenAI } from '@google/genai';

import CreditInsightService from './CreditInsightService.js';
import { AiUnavailableError } from '../../errors/index.js';

/**
 * Menerjemahkan skor kredit yang SUDAH dihitung deterministik oleh
 * creditScoring.js menjadi teks dalam Bahasa Indonesia, lewat Gemini.
 *
 * Prompt di bawah selalu menyertakan angka breakdown yang sudah jadi dan
 * secara eksplisit melarang model mengarang atau membulatkan ulang angka --
 * tugasnya murni merangkai kalimat dari data yang diberikan, bukan menilai
 * ulang. Sama seperti GeminiDocumentExtractionService: kegagalan apa pun
 * (kunci API, jaringan, respons kosong) diterjemahkan jadi AiUnavailableError
 * supaya pemanggil (ExplainCreditScore/DraftDecisionNotes) bisa menurunkan
 * fiturnya dengan rapi tanpa pernah menjatuhkan proses skor itu sendiri.
 */

const ACTION_LABEL = Object.freeze({
  APPROVE: 'MENYETUJUI',
  REJECT: 'MENOLAK',
  REQUEST_REVISION: 'MEMINTA REVISI PADA',
});

function formatBreakdown(score) {
  const b = score.breakdown ?? {};
  return (
    `Skor total: ${score.score} dari 100. Tingkat risiko: ${score.riskTier}. ` +
    `Rincian (dari total bobot 100): DSR ${b.dsr}/35 (rasio cicilan terhadap penghasilan ` +
    `${b.dsrRatio}%, batas ${b.dsrLimitPercent}%${b.overDsrLimit ? ', MELEBIHI BATAS' : ''}), ` +
    `status pekerjaan ${b.employment}/20, uang muka ${b.dp}/20, masa kerja ${b.tenure}/15, ` +
    `usia ${b.age}/10.`
  );
}

function buildExplainPrompt({ application, score }) {
  return [
    'Anda asisten staf kredit di perusahaan pembiayaan rumah (KPR). Berikut hasil skor kredit ' +
      'yang SUDAH dihitung oleh sistem aturan -- BUKAN oleh Anda. Tugas Anda HANYA menjelaskan ' +
      'angka-angka ini dengan bahasa natural untuk staf, dalam Bahasa Indonesia, 3-5 kalimat. ' +
      'JANGAN mengubah, membulatkan ulang, atau mengoreksi angka apa pun -- salin persis seperti ' +
      'yang diberikan. JANGAN menyimpulkan keputusan akhir (setuju/tolak) -- itu wewenang staf, ' +
      'bukan Anda.',
    '',
    formatBreakdown(score),
    `Data pengajuan: status pekerjaan ${application.employmentStatus}, masa kerja ` +
      `${application.employmentDurationMonths} bulan, uang muka ${application.dpPercentage}%.`,
    '',
    'Jelaskan komponen mana yang paling menekan atau mengangkat skor ini, dengan bahasa yang ' +
      'mudah dipahami staf non-teknis. Balas hanya dengan teks penjelasan, tanpa heading atau markdown.',
  ].join('\n');
}

function buildDraftNotesPrompt({ application, score, action }) {
  const actionLabel = ACTION_LABEL[action] ?? action;
  return [
    `Anda membantu staf menulis draft catatan resmi untuk keputusan ${actionLabel} pengajuan KPR ` +
      'ini. Catatan akan disimpan sebagai bagian dari riwayat keputusan yang bisa diaudit, jadi ' +
      'HARUS faktual, ringkas (2-4 kalimat), nada formal, dan HANYA merujuk angka yang diberikan ' +
      'di bawah -- JANGAN mengarang data, nama, atau angka baru yang tidak disebutkan di sini.',
    '',
    formatBreakdown(score),
    `Data pengajuan: status pekerjaan ${application.employmentStatus}, masa kerja ` +
      `${application.employmentDurationMonths} bulan, uang muka ${application.dpPercentage}%.`,
    '',
    'Tulis draft catatan keputusan dalam Bahasa Indonesia, siap ditinjau dan diedit staf sebelum ' +
      'dikirim lewat endpoint keputusan. Balas hanya dengan teks catatannya, tanpa heading, ' +
      'tanpa markdown, dan tanpa mengulang instruksi ini.',
  ].join('\n');
}

function buildApplicantSummaryPrompt({ review, prediction }) {
  const lines = (items) => (items.length ? items.map((item) => `- ${item}`).join('\n') : '- (tidak ada)');
  return [
    'Anda asisten ramah di aplikasi KPR yang menjelaskan hasil penilaian awal kepada NASABAH ' +
      '(bukan staf), dalam Bahasa Indonesia sehari-hari yang sopan, sapaan "kamu", 3-4 kalimat. ' +
      'Semua penilaian di bawah SUDAH dihitung sistem aturan -- BUKAN oleh Anda. Aturan: ' +
      'JANGAN menyebut angka skor; JANGAN menjanjikan atau memastikan pengajuan disetujui atau ditolak; ' +
      'JANGAN mengarang angka, syarat, atau saran yang tidak tertulis di bawah; salin angka persis.',
    '',
    `Prediksi: ${prediction.label} (tingkat risiko perkiraan ${prediction.estimatedRiskTier}).`,
    `Rasio cicilan terhadap penghasilan (DSR): ${review.dsr.ratio}%, batas ${review.dsr.limit}%.`,
    'Hal yang sudah baik:',
    lines(prediction.strengths),
    'Hal yang perlu perhatian:',
    lines(prediction.concerns),
    'Saran yang boleh disebut:',
    lines(prediction.improvementTips),
    '',
    'Tutup dengan pengingat bahwa keputusan akhir ada di petugas setelah dokumen diperiksa. ' +
      'Balas hanya dengan teks ringkasannya, tanpa heading atau markdown.',
  ].join('\n');
}

class GeminiCreditInsightService extends CreditInsightService {
  #client;
  #model;

  constructor({ apiKey, model }) {
    super();
    this.#client = new GoogleGenAI({ apiKey });
    this.#model = model;
  }

  async explainScore({ application, score }) {
    const narrative = await this.#generate(buildExplainPrompt({ application, score }));
    return { narrative };
  }

  async draftDecisionNotes({ application, score, action }) {
    const draftNotes = await this.#generate(buildDraftNotesPrompt({ application, score, action }));
    return { draftNotes };
  }

  async summarizeForApplicant({ review, prediction }) {
    const narrative = await this.#generate(buildApplicantSummaryPrompt({ review, prediction }));
    return { narrative };
  }

  async #generate(prompt) {
    let response;
    try {
      response = await this.#client.models.generateContent({
        model: this.#model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
      });
    } catch (error) {
      throw new AiUnavailableError(`Pemanggilan model AI gagal: ${error.message}`);
    }

    const text = (response.text ?? '').trim();
    if (!text) {
      throw new AiUnavailableError('Model AI tidak mengembalikan teks.');
    }
    return text;
  }
}

export default GeminiCreditInsightService;
