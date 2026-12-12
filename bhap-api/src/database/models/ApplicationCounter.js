import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_application_counters. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class ApplicationCounter extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return ApplicationCounter.init(
      {
        year: { type: DataTypes.INTEGER, primaryKey: true, field: 'YEAR' }, // NUMBER(4)
        lastValue: { type: DataTypes.INTEGER, field: 'LAST_VALUE' }, // NUMBER(8) NOT NULL DEFAULT 0
      },
      { sequelize, modelName: 'ApplicationCounter', tableName: 'GRY_APPLICATION_COUNTERS', timestamps: false }
    );
  }
}

export default ApplicationCounter;
