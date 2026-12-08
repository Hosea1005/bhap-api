import { GoogleGenAI } from '@google/genai';

import DocumentExtractionService from './DocumentExtractionService.js';
import { DOCUMENT_TYPE } from '../../constants.js';
import { AiUnavailableError } from '../../errors/index.js';

/**
 * Ekstraksi field dari KTP/NPWP/slip gaji lewat Gemini (vision untuk gambar,
 * document understanding untuk PDF -- lihat UPLOAD.documentMimeTypes di
 * config/http.js: hanya image/jpeg, image/png, dan
 * application/pdf yang mungkin sampai ke sini).
 *
 * Dipilih di atas Claude karena Gemini API punya tier gratis lewat Google AI
 * Studio (lihat README bagian "Asisten dokumen AI"). Model diminta menjawab
 * JSON lewat instruksi teks, bukan dipaksa lewat responseSchema/tool-use --
 * cukup untuk tiga bentuk dokumen sederhana di sini.
 *
 * Tidak pernah melempar detail error Google ke pemanggil: semua kegagalan
 * diterjemahkan jadi AiUnavailableError, dan AssistDocumentVerification tetap
 * mengizinkan staf memverifikasi dokumen secara manual seperti biasa kalau
 * ini gagal.
 *
 * Slip gaji sengaja diberi instruksi paling panjang di antara ketiganya --
 * formatnya paling bervariasi antar perusahaan (ada yang pisah bruto/neto,
 * ada yang cuma satu angka, ada yang sama sekali bukan slip gaji tapi
 * terunggah ke sini). `isLikelyPayslip` dan `grossIncome` di bawah dipakai
 * documentMatch.js untuk menaikkan level kehati-hatian, bukan untuk
 * menggantikan pembacaan manual staf.
 */

const PROMPT_BY_TYPE = Object.freeze({
  [DOCUMENT_TYPE.KTP]: {
    instruction:
      'Ini foto atau scan KTP (kartu identitas Indonesia). Ekstrak SEMUA field yang tertulis ' +
      'di kartu: NIK (16 digit), nama lengkap, tempat lahir, tanggal lahir (format YYYY-MM-DD), ' +
      'jenis kelamin, golongan darah, alamat (jalan/nomor saja, tanpa RT/RW/kelurahan), RT/RW ' +
      '(format "001/002"), kelurahan/desa, kecamatan, agama, status perkawinan, pekerjaan, ' +
      'kewarganegaraan, dan berlaku hingga (YYYY-MM-DD atau "SEUMUR HIDUP").',
    schema:
      '{"nik": string|null, "name": string|null, "placeOfBirth": string|null, ' +
      '"birthDate": string|null, "gender": string|null, "bloodType": string|null, ' +
      '"address": string|null, "rtRw": string|null, "village": string|null, ' +
      '"district": string|null, "religion": string|null, "maritalStatus": string|null, ' +
      '"occupation": string|null, "nationality": string|null, "validUntil": string|null}',
  },
  [DOCUMENT_TYPE.SLIP_GAJI]: {
    instruction:
      'Dokumen ini DIKLAIM sebagai slip gaji karyawan. Format slip gaji berbeda-beda antar ' +
      'perusahaan, jadi perhatikan baik-baik sebelum mengekstrak:\n' +
      '1. Periksa dulu apakah berkas ini benar tampak seperti slip gaji (ada nama perusahaan, ' +
      'periode gaji, dan rincian komponen penggajian). Kalau ini jelas bukan slip gaji -- misalnya ' +
      'KTP, rekening koran, atau dokumen tidak berhubungan -- set isLikelyPayslip ke false dan ' +
      'biarkan field angka null.\n' +
      '2. Slip gaji sering memisahkan GAJI BRUTO/KOTOR (sebelum potongan pajak, BPJS, dll) dari ' +
      'GAJI BERSIH/NETO/TAKE-HOME PAY (yang benar-benar diterima karyawan). Kalau kedua angka ' +
      'ada, isi grossIncome dengan yang bruto dan monthlyIncome dengan yang bersih/take-home -- ' +
      'monthlyIncome HARUS angka yang diterima karyawan, BUKAN gaji bruto.\n' +
      '3. Kalau slip hanya mencantumkan satu angka gaji tanpa rincian bruto/neto (format ringkas), ' +
      'anggap angka itu sebagai take-home pay: isi monthlyIncome dengan angka itu dan biarkan ' +
      'grossIncome null.\n' +
      '4. Kalau sama sekali tidak ada angka gaji bulanan yang bisa dibaca dengan yakin, biarkan ' +
      'monthlyIncome null -- jangan menebak atau mengarang angka.\n' +
      'Semua angka dalam Rupiah murni, tanpa pemisah ribuan atau simbol mata uang.',
    schema:
      '{"isLikelyPayslip": boolean, "name": string|null, "grossIncome": number|null, ' +
      '"monthlyIncome": number|null}',
  },
  [DOCUMENT_TYPE.NPWP]: {
    instruction: 'Ini kartu NPWP. Ekstrak nomor NPWP dan nama wajib pajak persis seperti tertulis.',
    schema: '{"npwp": string|null, "name": string|null}',
  },
});

class GeminiDocumentExtractionService extends DocumentExtractionService {
  #client;
  #model;

  constructor({ apiKey, model }) {
    super();
    this.#client = new GoogleGenAI({ apiKey });
    this.#model = model;
  }

  async extract({ buffer, mimeType, docType }) {
    const prompt = PROMPT_BY_TYPE[docType];
    if (!prompt) {
      // Seharusnya tidak pernah terjadi -- ck_gry_documents_type hanya
      // mengizinkan tiga nilai di atas. Dilaporkan sebagai hasil kosong,
      // bukan error, supaya satu jenis dokumen yang tak dikenal tidak
      // menjatuhkan seluruh permintaan.
      return {
        fields: {},
        confidence: 'low',
        warnings: [`Jenis dokumen ${docType} tidak didukung asisten AI.`],
      };
    }

    let response;
    try {
      response = await this.#client.models.generateContent({
        model: this.#model,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: buffer.toString('base64') } },
              {
                text:
                  `${prompt.instruction}\n\n` +
                  'Balas HANYA dengan JSON satu baris, tanpa penjelasan dan tanpa markdown, ' +
                  'persis bentuk ini (null untuk field yang tidak terbaca, jangan mengarang nilai):\n' +
                  `{"fields": ${prompt.schema}, "confidence": "high"|"medium"|"low", "warnings": string[]}`,
              },
            ],
          },
        ],
      });
    } catch (error) {
      throw new AiUnavailableError(`Pemanggilan model AI gagal: ${error.message}`);
    }

    return this.#parse(response);
  }

  #parse(response) {
    const text = response.text ?? '';
    // Model kadang tetap membungkus JSON dengan ```json walau diminta tidak --
    // dibersihkan di sini daripada menambah kerumitan pada prompt.
    const cleaned = text.replace(/```json|```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      throw new AiUnavailableError('Model AI tidak mengembalikan JSON yang bisa dibaca.');
    }

    return {
      fields: parsed.fields ?? {},
      confidence: parsed.confidence ?? 'low',
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
    };
  }
}

export default GeminiDocumentExtractionService;
