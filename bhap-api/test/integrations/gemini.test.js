import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Models } from '@google/genai';

import GeminiCreditInsightService from '../../src/integrations/ai/GeminiCreditInsightService.js';
import GeminiDocumentExtractionService from '../../src/integrations/ai/GeminiDocumentExtractionService.js';
import CreditInsightService from '../../src/integrations/ai/CreditInsightService.js';
import DocumentExtractionService from '../../src/integrations/ai/DocumentExtractionService.js';
import { AiUnavailableError } from '../../src/errors/index.js';

afterEach(() => mock.restoreAll());

/**
 * Jawaban model palsu: tak ada panggilan jaringan. SDK meneruskan permintaan ke salah satu dari dua
 * jalur internal ini (tergantung opsi continuation), jadi keduanya diganti dengan fungsi yang sama.
 */
function stubGemini(answer) {
  const fn = mock.fn(async (params) => (typeof answer === 'function' ? answer(params) : answer));
  mock.method(Models.prototype, 'generateContentInternal', fn);
  mock.method(Models.prototype, 'generateContentWithContinuation', fn);
  return fn;
}
const promptOf = (fn, n = 0) => fn.mock.calls[n].arguments[0].contents[0].parts.at(-1).text;

const score = { score: 72, riskTier: 'MEDIUM', breakdown: { dsr: 25, dsrRatio: 31.5, dsrLimitPercent: 40, overDsrLimit: false, employment: 20, dp: 10, tenure: 10, age: 7 } };
const application = { employmentStatus: 'PERMANENT', employmentDurationMonths: 36, dpPercentage: 20 };

test('kelas dasar AI melempar "belum diimplementasikan"', async () => {
  const insight = new CreditInsightService();
  await assert.rejects(insight.explainScore({}), /CreditInsightService\.explainScore\(\) belum diimplementasikan/);
  await assert.rejects(insight.draftDecisionNotes({}), /draftDecisionNotes/);
  await assert.rejects(insight.summarizeForApplicant({}), /summarizeForApplicant/);
  const extraction = new DocumentExtractionService();
  await assert.rejects(extraction.extract({}), /DocumentExtractionService\.extract/);
  await assert.rejects(extraction.classify({}), /classify/);
});

test('insight kredit: prompt memuat angka sistem apa adanya; jawaban di-trim', async () => {
  const fn = stubGemini({ text: '  Skor didorong uang muka.  ' });
  const ai = new GeminiCreditInsightService({ apiKey: 'kunci-palsu', model: 'gemini-test' });

  assert.deepEqual(await ai.explainScore({ application, score }), { narrative: 'Skor didorong uang muka.' });
  const prompt = promptOf(fn);
  assert.match(prompt, /Skor total: 72 dari 100\. Tingkat risiko: MEDIUM/);
  assert.match(prompt, /DSR 25\/35 \(rasio cicilan terhadap penghasilan 31\.5%, batas 40%\)/);
  assert.doesNotMatch(prompt, /MELEBIHI BATAS/);
  assert.equal(fn.mock.calls[0].arguments[0].model, 'gemini-test');

  assert.deepEqual(await ai.draftDecisionNotes({ application, score: { ...score, breakdown: { ...score.breakdown, overDsrLimit: true } }, action: 'REJECT' }),
    { draftNotes: 'Skor didorong uang muka.' });
  assert.match(promptOf(fn, 1), /keputusan MENOLAK/);
  assert.match(promptOf(fn, 1), /MELEBIHI BATAS/);

  await ai.draftDecisionNotes({ application, score: { score: 1, riskTier: 'HIGH' }, action: 'ACTION_BARU' });
  assert.match(promptOf(fn, 2), /keputusan ACTION_BARU/);
  assert.match(promptOf(fn, 2), /DSR undefined\/35/);
});

test('ringkasan nasabah: daftar kosong ditulis "(tidak ada)"', async () => {
  const fn = stubGemini({ text: 'Halo, pengajuanmu terlihat baik.' });
  const ai = new GeminiCreditInsightService({ apiKey: 'k', model: 'm' });
  const review = { dsr: { ratio: 30, limit: 40 } };
  await ai.summarizeForApplicant({ review, prediction: { label: 'BAIK', estimatedRiskTier: 'LOW', strengths: ['DP besar'], concerns: [], improvementTips: [] } });
  const prompt = promptOf(fn);
  assert.match(prompt, /Prediksi: BAIK \(tingkat risiko perkiraan LOW\)/);
  assert.match(prompt, /- DP besar/);
  assert.match(prompt, /Hal yang perlu perhatian:\n- \(tidak ada\)/);
});

test('insight kredit: gagal panggil atau teks kosong -> AiUnavailableError', async () => {
  stubGemini(() => { throw new Error('quota habis'); });
  const ai = new GeminiCreditInsightService({ apiKey: 'k', model: 'm' });
  await assert.rejects(ai.explainScore({ application, score }), (e) => e instanceof AiUnavailableError && /quota habis/.test(e.message));
  mock.restoreAll();
  stubGemini({ text: '   ' });
  await assert.rejects(ai.explainScore({ application, score }), /tidak mengembalikan teks/);
  mock.restoreAll();
  stubGemini({});
  await assert.rejects(ai.explainScore({ application, score }), /tidak mengembalikan teks/);
});

const file = { buffer: Buffer.from('gambar'), mimeType: 'image/jpeg' };

test('ekstraksi: berkas dikirim base64, JSON (boleh dibungkus ```json) diurai', async () => {
  const fn = stubGemini({ text: '```json\n{"fields":{"nik":"3201"},"confidence":"high","warnings":["buram"],"detectedType":"KTP"}\n```' });
  const ai = new GeminiDocumentExtractionService({ apiKey: 'k', model: 'm' });
  assert.deepEqual(await ai.extract({ ...file, docType: 'KTP' }), { fields: { nik: '3201' }, confidence: 'high', warnings: ['buram'], detectedType: 'KTP' });
  const parts = fn.mock.calls[0].arguments[0].contents[0].parts;
  assert.deepEqual(parts[0], { inlineData: { mimeType: 'image/jpeg', data: Buffer.from('gambar').toString('base64') } });
  assert.match(parts[1].text, /Ini foto atau scan KTP/);

  mock.restoreAll();
  stubGemini({ text: '{"warnings":"bukan array"}' });
  assert.deepEqual(await ai.extract({ ...file, docType: 'SLIP_GAJI' }), { fields: {}, confidence: 'low', warnings: [], detectedType: null });
  mock.restoreAll();
  stubGemini({ text: 'null' });
  assert.deepEqual(await ai.extract({ ...file, docType: 'NPWP' }), { fields: {}, confidence: 'low', warnings: [], detectedType: null });
});

test('ekstraksi: jenis tak didukung tanpa panggil model; error dan JSON rusak', async () => {
  const fn = stubGemini({ text: '{}' });
  const ai = new GeminiDocumentExtractionService({ apiKey: 'k', model: 'm' });
  const unsupported = await ai.extract({ ...file, docType: 'REKENING_KORAN' });
  assert.equal(unsupported.confidence, 'low');
  assert.match(unsupported.warnings[0], /REKENING_KORAN tidak didukung/);
  assert.equal(fn.mock.callCount(), 0);

  mock.restoreAll();
  stubGemini(() => { throw new Error('timeout'); });
  await assert.rejects(ai.extract({ ...file, docType: 'KTP' }), /Pemanggilan model AI gagal: timeout/);
  mock.restoreAll();
  stubGemini({});
  await assert.rejects(ai.extract({ ...file, docType: 'KTP' }), /tidak mengembalikan JSON/);
});

test('klasifikasi: memakai batas waktu; default saat field hilang; error', async () => {
  const fn = stubGemini({ text: '{"detectedType":"NPWP","confidence":"medium"}' });
  const ai = new GeminiDocumentExtractionService({ apiKey: 'k', model: 'm' });
  assert.deepEqual(await ai.classify(file), { detectedType: 'NPWP', confidence: 'medium' });
  assert.ok(fn.mock.calls[0].arguments[0].config.abortSignal instanceof AbortSignal);

  mock.restoreAll();
  stubGemini({ text: '{}' });
  assert.deepEqual(await ai.classify(file), { detectedType: null, confidence: 'low' });
  mock.restoreAll();
  stubGemini(() => { throw new Error('aborted'); });
  await assert.rejects(ai.classify(file), /Pemanggilan model AI gagal: aborted/);
});
