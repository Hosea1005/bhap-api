import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_revision_requests. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class RevisionRequest extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return RevisionRequest.init(
      {
        revisionRequestsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'REVISION_REQUESTS_ID' }, // NUMBER
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER NOT NULL
        docType: { type: DataTypes.STRING(20), field: 'DOC_TYPE' }, // VARCHAR2(20) NOT NULL
        reason: { type: DataTypes.STRING(500), field: 'REASON' }, // VARCHAR2(500) NOT NULL
        requestedBy: { type: DataTypes.INTEGER, field: 'REQUESTED_BY' }, // NUMBER NOT NULL
        requestedAt: { type: DataTypes.DATE, field: 'REQUESTED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        resolvedAt: { type: DataTypes.DATE, field: 'RESOLVED_AT' }, // TIMESTAMP(6)
      },
      { sequelize, modelName: 'RevisionRequest', tableName: 'GRY_REVISION_REQUESTS', timestamps: false }
    );
  }
}

export default RevisionRequest;
