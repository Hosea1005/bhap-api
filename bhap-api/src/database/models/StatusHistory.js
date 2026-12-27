import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_status_history. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class StatusHistory extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return StatusHistory.init(
      {
        statusHistoryId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'STATUS_HISTORY_ID' }, // NUMBER
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER NOT NULL
        fromStatus: { type: DataTypes.STRING(30), field: 'FROM_STATUS' }, // VARCHAR2(30)
        toStatus: { type: DataTypes.STRING(30), field: 'TO_STATUS' }, // VARCHAR2(30) NOT NULL
        changedBy: { type: DataTypes.INTEGER, field: 'CHANGED_BY' }, // NUMBER
        notes: { type: DataTypes.STRING(500), field: 'NOTES' }, // VARCHAR2(500)
        changedAt: { type: DataTypes.DATE, field: 'CHANGED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        event: { type: DataTypes.STRING(30), field: 'EVENT' }, // VARCHAR2(30)
        docType: { type: DataTypes.STRING(20), field: 'DOC_TYPE' }, // VARCHAR2(20)
        actorRole: { type: DataTypes.STRING(20), field: 'ACTOR_ROLE' }, // VARCHAR2(20) (diperlebar di sql/20)
      },
      { sequelize, modelName: 'StatusHistory', tableName: 'GRY_STATUS_HISTORY', timestamps: false }
    );
  }
}

export default StatusHistory;
