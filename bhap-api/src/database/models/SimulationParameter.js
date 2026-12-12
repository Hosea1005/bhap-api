import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_simulation_parameters. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class SimulationParameter extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return SimulationParameter.init(
      {
        parametersId: { type: DataTypes.INTEGER, primaryKey: true, field: 'PARAMETERS_ID' }, // NUMBER(1) DEFAULT 1
        dsrLimitPercent: { type: DataTypes.DOUBLE, field: 'DSR_LIMIT_PERCENT' }, // NUMBER(5,2) NOT NULL
        dpMinPercent: { type: DataTypes.DOUBLE, field: 'DP_MIN_PERCENT' }, // NUMBER(5,2) NOT NULL
        dpMaxPercent: { type: DataTypes.DOUBLE, field: 'DP_MAX_PERCENT' }, // NUMBER(5,2) NOT NULL
        tenorMinMonths: { type: DataTypes.INTEGER, field: 'TENOR_MIN_MONTHS' }, // NUMBER(3) NOT NULL
        tenorMaxMonths: { type: DataTypes.INTEGER, field: 'TENOR_MAX_MONTHS' }, // NUMBER(3) NOT NULL
        minAgeYears: { type: DataTypes.INTEGER, field: 'MIN_AGE_YEARS' }, // NUMBER(3) NOT NULL
        maxFileSizeBytes: { type: DataTypes.INTEGER, field: 'MAX_FILE_SIZE_BYTES' }, // NUMBER(10) NOT NULL
        previewDpPercent: { type: DataTypes.DOUBLE, field: 'PREVIEW_DP_PERCENT' }, // NUMBER(5,2) NOT NULL
        previewTenorMonths: { type: DataTypes.INTEGER, field: 'PREVIEW_TENOR_MONTHS' }, // NUMBER(3) NOT NULL
        previewRatesId: { type: DataTypes.INTEGER, field: 'PREVIEW_RATES_ID' }, // NUMBER
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        updatedBy: { type: DataTypes.INTEGER, field: 'UPDATED_BY' }, // NUMBER
      },
      { sequelize, modelName: 'SimulationParameter', tableName: 'GRY_SIMULATION_PARAMETERS', timestamps: false }
    );
  }
}

export default SimulationParameter;
