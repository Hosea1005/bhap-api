import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_app_users. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class AppUser extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return AppUser.init(
      {
        appUsersId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'APP_USERS_ID' }, // NUMBER
        name: { type: DataTypes.STRING(1000), field: 'NAME' }, // VARCHAR2(1000) NOT NULL
        email: { type: DataTypes.STRING(1000), field: 'EMAIL' }, // VARCHAR2(1000) NOT NULL
        passwordHash: { type: DataTypes.STRING(255), field: 'PASSWORD_HASH' }, // VARCHAR2(255) NOT NULL
        role: { type: DataTypes.STRING(20), field: 'ROLE' }, // VARCHAR2(20) NOT NULL DEFAULT 'NASABAH'
        phone: { type: DataTypes.STRING(1000), field: 'PHONE' }, // VARCHAR2(1000)
        isActive: { type: DataTypes.INTEGER, field: 'IS_ACTIVE' }, // NUMBER(1) NOT NULL DEFAULT 1
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
        dataConsentAt: { type: DataTypes.DATE, field: 'DATA_CONSENT_AT' }, // TIMESTAMP(6)
        preferredBranchesId: { type: DataTypes.INTEGER, field: 'PREFERRED_BRANCHES_ID' }, // NUMBER
        branchesId: { type: DataTypes.INTEGER, field: 'BRANCHES_ID' }, // NUMBER
        lastLoginAt: { type: DataTypes.DATE, field: 'LAST_LOGIN_AT' }, // TIMESTAMP(6)
        invitationStatus: { type: DataTypes.STRING(10), field: 'INVITATION_STATUS' }, // VARCHAR2(10)
        emailHash: { type: DataTypes.STRING(64), field: 'EMAIL_HASH' }, // VARCHAR2(64)
      },
      { sequelize, modelName: 'AppUser', tableName: 'GRY_APP_USERS', timestamps: false }
    );
  }
}

export default AppUser;
