import { abstractMethod } from '../../utils/abstractMethod.js';

/**
 * Ekstraksi field terstruktur dari berkas dokumen (KTP, NPWP, slip gaji).
 *
 * Kontrak ini sengaja tidak tahu dan tidak peduli siapa yang mengerjakannya di
 * baliknya -- model bahasa, OCR konvensional, atau layanan pihak ketiga lain.
 * Service yang memakainya hanya butuh bentuk hasil yang konsisten, sehingga
 * bisa diuji dengan tiruan tanpa pernah memanggil API sungguhan, dan
 * implementasinya bisa diganti tanpa menyentuh service.
 */
class DocumentExtractionService {
  /**
   * @param {{ buffer: Buffer, mimeType: string, docType: string }} file
   * @returns {Promise<{
   *   fields: Record<string, string|number|null>,
   *   confidence: 'high'|'medium'|'low',
   *   warnings: string[],
   *   detectedType?: string|null
   * }>}
   */
  async extract(file) {
    abstractMethod('DocumentExtractionService', 'extract');
  }

  /**
   * Mengenali jenis dokumen tanpa diberi tahu klaim nasabah.
   * @param {{ buffer: Buffer, mimeType: string }} file
   * @returns {Promise<{ detectedType: string|null, confidence: 'high'|'medium'|'low' }>}
   */
  async classify(file) {
    abstractMethod('DocumentExtractionService', 'classify');
  }
}

export default DocumentExtractionService;
