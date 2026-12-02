'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class DocumentRepository {
  async findById(id, tx) { abstractMethod('DocumentRepository', 'findById'); }
  async listByApplication(applicationsId) { abstractMethod('DocumentRepository', 'listByApplication'); }
  async create(data, tx) { abstractMethod('DocumentRepository', 'create'); }
  async verify(id, patch, tx) { abstractMethod('DocumentRepository', 'verify'); }
  /** Mengembalikan seluruh dokumen VERIFIED ke PENDING saat diminta perbaikan. */
  async resetVerification(applicationsId, tx) { abstractMethod('DocumentRepository', 'resetVerification'); }
  /** Jenis dokumen berbeda yang sudah berstatus VERIFIED pada satu pengajuan. */
  async verifiedTypes(applicationsId, tx) { abstractMethod('DocumentRepository', 'verifiedTypes'); }
}

module.exports = DocumentRepository;
