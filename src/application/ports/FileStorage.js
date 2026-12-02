'use strict';

const { abstractMethod } = require('../../domain/shared/abstractMethod');

/** Penyimpanan berkas. Path yang dikembalikan adalah kunci internal, bukan URL. */
class FileStorage {
  async save(buffer, meta) { abstractMethod('FileStorage', 'save'); }
  async readStream(storageKey) { abstractMethod('FileStorage', 'readStream'); }
  async remove(storageKey) { abstractMethod('FileStorage', 'remove'); }
}

module.exports = FileStorage;
