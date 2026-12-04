import IdentityVerificationService from './IdentityVerificationService.js';

/**
 * Adapter generik berbasis fetch() untuk verifikasi NIK ke Dukcapil lewat
 * vendor e-KYC berlisensi (Verihubs, Privy, VIDA, Didit, dll).
 *
 * PENTING -- INI TEMPLATE, BUKAN INTEGRASI SIAP PAKAI: setiap vendor punya
 * bentuk request/response, skema autentikasi (API key di header vs
 * HMAC-signed request vs OAuth client-credentials), dan nama field yang
 * berbeda-beda. Request/response di bawah ini mengikuti pola e-KYC yang
 * paling umum (API key di header, body JSON berisi nik/name/birthDate,
 * respons berisi flag ditemukan + data pembanding) sebagai TITIK AWAL.
 * Sebelum dipakai produksi, sesuaikan method `verifyNik` dengan dokumentasi
 * API vendor yang benar-benar sudah punya kontrak kerja sama (PKS) dengan
 * perusahaan -- lihat README bagian "Verifikasi identitas (Dukcapil)".
 *
 * Dibuat sebagai fetch() polos (bukan SDK vendor tertentu) supaya tidak ada
 * dependency pihak ketiga yang mengikat sebelum vendor benar-benar dipilih;
 * ganti isi method ini dengan SDK resmi vendor kalau itu yang dipakai nanti.
 */
class HttpIdentityVerificationService extends IdentityVerificationService {
  /**
   * @param {{ provider: string, baseUrl: string, apiKey: string }} config
   */
  constructor({ provider, baseUrl, apiKey }) {
    super();
    this.provider = provider;
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
  }

  async verifyNik({ nik, name, birthDate }) {
    const response = await fetch(`${this.baseUrl}/v1/identity/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ nik, name, birth_date: birthDate }),
    });

    if (!response.ok) {
      throw new Error(
        `Verifikasi identitas ke provider "${this.provider}" gagal (HTTP ${response.status}).`
      );
    }

    const data = await response.json();

    // Bentuk respons di bawah ini ASUMSI -- sesuaikan dengan dokumentasi
    // vendor yang sebenarnya dipakai.
    return {
      found: Boolean(data.found ?? data.is_valid ?? false),
      name: data.name ?? null,
      birthDate: data.birth_date ?? data.birthDate ?? null,
    };
  }
}

export default HttpIdentityVerificationService;
