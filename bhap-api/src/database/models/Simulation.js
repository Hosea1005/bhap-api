import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_simulations. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Simulation extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Simulation.init(
      {
        simulationsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'SIMULATIONS_ID' }, // NUMBER
        appUsersId: { type: DataTypes.INTEGER, field: 'APP_USERS_ID' }, // NUMBER
        propertiesId: { type: DataTypes.INTEGER, field: 'PROPERTIES_ID' }, // NUMBER
        ratesId: { type: DataTypes.INTEGER, field: 'RATES_ID' }, // NUMBER NOT NULL
        simulationType: { type: DataTypes.STRING(20), field: 'SIMULATION_TYPE' }, // VARCHAR2(20) NOT NULL
        propertyPrice: { type: DataTypes.DOUBLE, field: 'PROPERTY_PRICE' }, // NUMBER(15,2)
        dpPercentage: { type: DataTypes.DOUBLE, field: 'DP_PERCENTAGE' }, // NUMBER(5,2)
        interestRateSnapshot: { type: DataTypes.DOUBLE, field: 'INTEREST_RATE_SNAPSHOT' }, // NUMBER(5,2) NOT NULL
        tenorMonths: { type: DataTypes.INTEGER, field: 'TENOR_MONTHS' }, // NUMBER(3)
        monthlyInstallment: { type: DataTypes.DOUBLE, field: 'MONTHLY_INSTALLMENT' }, // NUMBER(15,2)
        maxAffordablePrice: { type: DataTypes.DOUBLE, field: 'MAX_AFFORDABLE_PRICE' }, // NUMBER(15,2)
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        monthlyIncome: { type: DataTypes.STRING(1000), field: 'MONTHLY_INCOME' }, // VARCHAR2(1000)
        existingInstallment: { type: DataTypes.STRING(1000), field: 'EXISTING_INSTALLMENT' }, // VARCHAR2(1000)
      },
      { sequelize, modelName: 'Simulation', tableName: 'GRY_SIMULATIONS', timestamps: false }
    );
  }
}

export default Simulation;
