import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_app_confirmations. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class AppConfirmation extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return AppConfirmation.init(
      {
        confirmationId: { type: DataTypes.STRING(40), primaryKey: true, field: 'CONFIRMATION_ID' }, // VARCHAR2(40)
        // NULL = konfirmasi sebelum pengajuan yang belum dipakai (sql/16-fe-requests.sql).
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER
        appUsersId: { type: DataTypes.INTEGER, field: 'APP_USERS_ID' }, // NUMBER NOT NULL
        channel: { type: DataTypes.STRING(20), field: 'CHANNEL' }, // VARCHAR2(20) NOT NULL
        status: { type: DataTypes.STRING(20), field: 'STATUS' }, // VARCHAR2(20) NOT NULL DEFAULT 'PENDING'
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        expiresAt: { type: DataTypes.DATE, field: 'EXPIRES_AT' }, // TIMESTAMP(6) NOT NULL
        decidedAt: { type: DataTypes.DATE, field: 'DECIDED_AT' }, // TIMESTAMP(6)
      },
      { sequelize, modelName: 'AppConfirmation', tableName: 'GRY_APP_CONFIRMATIONS', timestamps: false }
    );
  }
}

export default AppConfirmation;
