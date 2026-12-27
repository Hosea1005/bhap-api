import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_akad_schedules (sql/20-role-pemutus-adk.sql). Satu baris per
 * jadwal; paling banyak satu ACTIVE per pengajuan (uq_gry_akad_schedules_active).
 * Relasi ada di models/index.js.
 */
class AkadSchedule extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return AkadSchedule.init(
      {
        akadSchedulesId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'AKAD_SCHEDULES_ID' }, // NUMBER
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER NOT NULL
        scheduledAt: { type: DataTypes.DATE, field: 'SCHEDULED_AT' }, // TIMESTAMP NOT NULL (UTC)
        branchesId: { type: DataTypes.INTEGER, field: 'BRANCHES_ID' }, // NUMBER NOT NULL
        notaryName: { type: DataTypes.STRING(150), field: 'NOTARY_NAME' }, // VARCHAR2(150) NOT NULL
        notes: { type: DataTypes.STRING(1000), field: 'NOTES' }, // VARCHAR2(1000) NOT NULL
        status: { type: DataTypes.STRING(20), field: 'STATUS' }, // VARCHAR2(20) NOT NULL DEFAULT 'ACTIVE'
        reason: { type: DataTypes.STRING(500), field: 'REASON' }, // VARCHAR2(500)
        createdBy: { type: DataTypes.INTEGER, field: 'CREATED_BY' }, // NUMBER NOT NULL
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP NOT NULL DEFAULT SYSTIMESTAMP
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP
      },
      { sequelize, modelName: 'AkadSchedule', tableName: 'GRY_AKAD_SCHEDULES', timestamps: false }
    );
  }
}

export default AkadSchedule;
