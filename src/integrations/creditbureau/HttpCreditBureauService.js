import CreditBureauService from './CreditBureauService.js';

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
   * @param {{ provider: string, baseUrl: string, apiKey: string }} config
   */
  constructor({ provider, baseUrl, apiKey }) {
    super();
    this.provider = provider;
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
  }

  async checkDebtor({ nik, name, birthDate }) {
    const response = await fetch(`${this.baseUrl}/v1/credit-bureau/check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ nik, name, birth_date: birthDate }),
    });

    if (!response.ok) {
      throw new Error(
        `Cek riwayat kredit ke provider "${this.provider}" gagal (HTTP ${response.status}).`
      );
    }

    const data = await response.json();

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
