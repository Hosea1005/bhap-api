import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_approvals. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Approval extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Approval.init(
      {
        approvalsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'APPROVALS_ID' }, // NUMBER
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER NOT NULL
        reviewerId: { type: DataTypes.INTEGER, field: 'REVIEWER_ID' }, // NUMBER NOT NULL
        action: { type: DataTypes.STRING(20), field: 'ACTION' }, // VARCHAR2(20) NOT NULL
        notes: { type: DataTypes.STRING(1000), field: 'NOTES' }, // VARCHAR2(1000)
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        approvedAmount: { type: DataTypes.DOUBLE, field: 'APPROVED_AMOUNT' }, // NUMBER(15,2)
        approvedInstallment: { type: DataTypes.DOUBLE, field: 'APPROVED_INSTALLMENT' }, // NUMBER(15,2)
        suggestionsJson: { type: DataTypes.TEXT, field: 'SUGGESTIONS_JSON' }, // CLOB
        requestedDocsJson: { type: DataTypes.TEXT, field: 'REQUESTED_DOCS_JSON' }, // CLOB
        dueDate: { type: DataTypes.DATE, field: 'DUE_DATE' }, // DATE
        actorRole: { type: DataTypes.STRING(20), field: 'ACTOR_ROLE' }, // VARCHAR2(20) NOT NULL DEFAULT 'STAFF' (sql/20)
      },
      { sequelize, modelName: 'Approval', tableName: 'GRY_APPROVALS', timestamps: false }
    );
  }
}

export default Approval;
