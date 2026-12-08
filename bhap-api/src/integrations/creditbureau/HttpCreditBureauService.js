import CreditBureauService from './CreditBureauService.js';
import postJson from '../postJson.js';
import { CreditBureauUnavailableError } from '../../errors/index.js';

/**
 * Adapter generik berbasis fetch() untuk cek riwayat kredit ke biro kredit
 * berlisensi (mis. Pefindo Biro Kredit) atau agregator yang sudah menjadi
 * Pelapor SLIK OJK.
 *
 * PENTING -- INI TEMPLATE, BUKAN INTEGRASI SIAP PAKAI, dan BUKAN akses
 * langsung ke SLIK OJK: akses langsung ke SLIK mensyaratkan status Pelapor
 * (LJK terdaftar OJK, lihat POJK 18/2017 & perubahannya) -- itu proses
 * registrasi legal, bukan sekadar isi baseUrl/apiKey di sini. Request/
 * response di bawah mengikuti pola umum biro kredit (API key di header, body
 * JSON berisi nik/name/birthDate, respons berisi ringkasan kolektibilitas)
 * sebagai TITIK AWAL. Sebelum dipakai produksi, sesuaikan method
 * `checkDebtor` dengan dokumentasi API provider yang benar-benar sudah punya
 * kontrak -- lihat README bagian "Cek riwayat kredit (SLIK/biro kredit)".
 */
class HttpCreditBureauService extends CreditBureauService {
  /**
   * @param {{ provider: string, baseUrl: string, apiKey: string, timeoutMs?: number }} config
   */
  constructor({ provider, baseUrl, apiKey, timeoutMs = 10_000 }) {
    super();
    this.provider = provider;
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
  }

  async checkDebtor({ nik, name, birthDate }) {
    const data = await postJson({
      url: `${this.baseUrl}/v1/credit-bureau/check`,
      apiKey: this.apiKey,
      body: { nik, name, birth_date: birthDate },
      timeoutMs: this.timeoutMs,
      provider: this.provider,
      unavailable: () => new CreditBureauUnavailableError(),
    });

    // Bentuk respons di bawah ini ASUMSI -- sesuaikan dengan dokumentasi
    // provider yang sebenarnya dipakai.
    return {
      hasActiveBadDebt: Boolean(data.has_active_bad_debt ?? false),
      worstCollectibility: data.worst_collectibility ?? null,
      activeFacilitiesCount: Number(data.active_facilities_count ?? 0),
      asOfDate: data.as_of_date ?? null,
    };
  }
}

export default HttpCreditBureauService;
