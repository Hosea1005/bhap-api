import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_documents. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Document extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Document.init(
      {
        documentsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'DOCUMENTS_ID' }, // NUMBER
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER NOT NULL
        docType: { type: DataTypes.STRING(20), field: 'DOC_TYPE' }, // VARCHAR2(20) NOT NULL
        fileUrl: { type: DataTypes.STRING(500), field: 'FILE_URL' }, // VARCHAR2(500) NOT NULL
        fileSize: { type: DataTypes.INTEGER, field: 'FILE_SIZE' }, // NUMBER(10)
        mimeType: { type: DataTypes.STRING(100), field: 'MIME_TYPE' }, // VARCHAR2(100)
        verificationStatus: { type: DataTypes.STRING(20), field: 'VERIFICATION_STATUS' }, // VARCHAR2(20) NOT NULL DEFAULT 'PENDING'
        verifiedBy: { type: DataTypes.INTEGER, field: 'VERIFIED_BY' }, // NUMBER
        verifiedAt: { type: DataTypes.DATE, field: 'VERIFIED_AT' }, // TIMESTAMP(6)
        rejectionReason: { type: DataTypes.STRING(500), field: 'REJECTION_REASON' }, // VARCHAR2(500)
        uploadedAt: { type: DataTypes.DATE, field: 'UPLOADED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        fileName: { type: DataTypes.STRING(255), field: 'FILE_NAME' }, // VARCHAR2(255)
        isLatest: { type: DataTypes.INTEGER, field: 'IS_LATEST' }, // NUMBER(1) NOT NULL DEFAULT 1
      },
      { sequelize, modelName: 'Document', tableName: 'GRY_DOCUMENTS', timestamps: false }
    );
  }
}

export default Document;
