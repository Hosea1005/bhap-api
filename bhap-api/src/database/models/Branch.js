import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_branches. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Branch extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Branch.init(
      {
        branchesId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'BRANCHES_ID' }, // NUMBER
        name: { type: DataTypes.STRING(150), field: 'NAME' }, // VARCHAR2(150) NOT NULL
        address: { type: DataTypes.STRING(300), field: 'ADDRESS' }, // VARCHAR2(300) NOT NULL
        city: { type: DataTypes.STRING(100), field: 'CITY' }, // VARCHAR2(100) NOT NULL
        estimatedProcessingDays: { type: DataTypes.INTEGER, field: 'ESTIMATED_PROCESSING_DAYS' }, // NUMBER(3)
        isActive: { type: DataTypes.INTEGER, field: 'IS_ACTIVE' }, // NUMBER(1) NOT NULL DEFAULT 1
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
        // sql/16-fe-requests.sql
        latitude: { type: DataTypes.DOUBLE, field: 'LATITUDE' }, // NUMBER(9,6)
        longitude: { type: DataTypes.DOUBLE, field: 'LONGITUDE' }, // NUMBER(9,6)
      },
      { sequelize, modelName: 'Branch', tableName: 'GRY_BRANCHES', timestamps: false }
    );
  }
}

export default Branch;
