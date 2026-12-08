import { abstractMethod } from '../../utils/abstractMethod.js';

/** Penyimpanan berkas. Path yang dikembalikan adalah kunci internal, bukan URL. */
class FileStorage {
  async save(buffer, meta) { abstractMethod('FileStorage', 'save'); }
  async readStream(storageKey) { abstractMethod('FileStorage', 'readStream'); }
  async remove(storageKey) { abstractMethod('FileStorage', 'remove'); }
}

export default FileStorage;
