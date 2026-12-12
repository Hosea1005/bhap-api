import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_rates. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Rate extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Rate.init(
      {
        ratesId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'RATES_ID' }, // NUMBER
        rateName: { type: DataTypes.STRING(100), field: 'RATE_NAME' }, // VARCHAR2(100) NOT NULL
        interestRate: { type: DataTypes.DOUBLE, field: 'INTEREST_RATE' }, // NUMBER(5,2) NOT NULL
        minTenorMonths: { type: DataTypes.INTEGER, field: 'MIN_TENOR_MONTHS' }, // NUMBER(3) NOT NULL DEFAULT 12
        maxTenorMonths: { type: DataTypes.INTEGER, field: 'MAX_TENOR_MONTHS' }, // NUMBER(3) NOT NULL DEFAULT 360
        isActive: { type: DataTypes.INTEGER, field: 'IS_ACTIVE' }, // NUMBER(1) NOT NULL DEFAULT 1
        effectiveDate: { type: DataTypes.DATE, field: 'EFFECTIVE_DATE' }, // DATE NOT NULL DEFAULT SYSDATE
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        fixedPeriodMonths: { type: DataTypes.INTEGER, field: 'FIXED_PERIOD_MONTHS' }, // NUMBER(3)
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
      },
      { sequelize, modelName: 'Rate', tableName: 'GRY_RATES', timestamps: false }
    );
  }
}

export default Rate;
