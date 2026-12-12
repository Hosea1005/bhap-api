import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_audit_logs. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class AuditLog extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return AuditLog.init(
      {
        auditId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'AUDIT_ID' }, // NUMBER
        entityType: { type: DataTypes.STRING(30), field: 'ENTITY_TYPE' }, // VARCHAR2(30) NOT NULL
        entityId: { type: DataTypes.INTEGER, field: 'ENTITY_ID' }, // NUMBER NOT NULL
        field: { type: DataTypes.STRING(60), field: 'FIELD' }, // VARCHAR2(60) NOT NULL
        oldValue: { type: DataTypes.STRING(4000), field: 'OLD_VALUE' }, // VARCHAR2(4000)
        newValue: { type: DataTypes.STRING(4000), field: 'NEW_VALUE' }, // VARCHAR2(4000)
        changedBy: { type: DataTypes.INTEGER, field: 'CHANGED_BY' }, // NUMBER
        changedAt: { type: DataTypes.DATE, field: 'CHANGED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        reason: { type: DataTypes.STRING(500), field: 'REASON' }, // VARCHAR2(500)
      },
      { sequelize, modelName: 'AuditLog', tableName: 'GRY_AUDIT_LOGS', timestamps: false }
    );
  }
}

export default AuditLog;
