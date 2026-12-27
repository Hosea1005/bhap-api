import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_applications. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Application extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Application.init(
      {
        applicationsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'APPLICATIONS_ID' }, // NUMBER
        applicationNumber: { type: DataTypes.STRING(30), field: 'APPLICATION_NUMBER' }, // VARCHAR2(30) NOT NULL
        appUsersId: { type: DataTypes.INTEGER, field: 'APP_USERS_ID' }, // NUMBER NOT NULL
        propertiesId: { type: DataTypes.INTEGER, field: 'PROPERTIES_ID' }, // NUMBER NOT NULL
        ratesId: { type: DataTypes.INTEGER, field: 'RATES_ID' }, // NUMBER NOT NULL
        loanAmount: { type: DataTypes.DOUBLE, field: 'LOAN_AMOUNT' }, // NUMBER(15,2) NOT NULL
        tenorMonths: { type: DataTypes.INTEGER, field: 'TENOR_MONTHS' }, // NUMBER(3) NOT NULL
        dpPercentage: { type: DataTypes.DOUBLE, field: 'DP_PERCENTAGE' }, // NUMBER(5,2) NOT NULL
        propertyPriceSnapshot: { type: DataTypes.DOUBLE, field: 'PROPERTY_PRICE_SNAPSHOT' }, // NUMBER(15,2) NOT NULL
        interestRateSnapshot: { type: DataTypes.DOUBLE, field: 'INTEREST_RATE_SNAPSHOT' }, // NUMBER(5,2) NOT NULL
        monthlyInstallment: { type: DataTypes.DOUBLE, field: 'MONTHLY_INSTALLMENT' }, // NUMBER(15,2) NOT NULL
        employmentStatus: { type: DataTypes.STRING(30), field: 'EMPLOYMENT_STATUS' }, // VARCHAR2(30) NOT NULL
        employmentDurationMonths: { type: DataTypes.INTEGER, field: 'EMPLOYMENT_DURATION_MONTHS' }, // NUMBER(4) NOT NULL
        status: { type: DataTypes.STRING(30), field: 'STATUS' }, // VARCHAR2(30) NOT NULL DEFAULT 'SUBMITTED'
        submittedAt: { type: DataTypes.DATE, field: 'SUBMITTED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        decidedAt: { type: DataTypes.DATE, field: 'DECIDED_AT' }, // TIMESTAMP(6)
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
        branchesId: { type: DataTypes.INTEGER, field: 'BRANCHES_ID' }, // NUMBER
        dpSource: { type: DataTypes.STRING(20), field: 'DP_SOURCE' }, // VARCHAR2(20)
        maritalStatus: { type: DataTypes.STRING(1000), field: 'MARITAL_STATUS' }, // VARCHAR2(1000)
        address: { type: DataTypes.STRING(1000), field: 'ADDRESS' }, // VARCHAR2(1000)
        companyName: { type: DataTypes.STRING(1000), field: 'COMPANY_NAME' }, // VARCHAR2(1000)
        position: { type: DataTypes.STRING(1000), field: 'POSITION' }, // VARCHAR2(1000)
        statementsAccepted: { type: DataTypes.INTEGER, field: 'STATEMENTS_ACCEPTED' }, // NUMBER(1) NOT NULL DEFAULT 0
        previousApplicationsId: { type: DataTypes.INTEGER, field: 'PREVIOUS_APPLICATIONS_ID' }, // NUMBER
        revisionDueDate: { type: DataTypes.DATE, field: 'REVISION_DUE_DATE' }, // DATE
        approverRevisionCount: { type: DataTypes.INTEGER, field: 'APPROVER_REVISION_COUNT' }, // NUMBER(4) NOT NULL DEFAULT 0 (sql/20)
        monthlyIncome: { type: DataTypes.STRING(1000), field: 'MONTHLY_INCOME' }, // VARCHAR2(1000) NOT NULL
        existingInstallment: { type: DataTypes.STRING(1000), field: 'EXISTING_INSTALLMENT' }, // VARCHAR2(1000) NOT NULL
        birthDate: { type: DataTypes.STRING(1000), field: 'BIRTH_DATE' }, // VARCHAR2(1000) NOT NULL
      },
      { sequelize, modelName: 'Application', tableName: 'GRY_APPLICATIONS', timestamps: false }
    );
  }
}

export default Application;
