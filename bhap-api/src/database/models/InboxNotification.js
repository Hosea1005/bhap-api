import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_inbox_notifications. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class InboxNotification extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return InboxNotification.init(
      {
        notificationsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'NOTIFICATIONS_ID' }, // NUMBER
        appUsersId: { type: DataTypes.INTEGER, field: 'APP_USERS_ID' }, // NUMBER NOT NULL
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER
        type: { type: DataTypes.STRING(40), field: 'TYPE' }, // VARCHAR2(40) NOT NULL
        title: { type: DataTypes.STRING(200), field: 'TITLE' }, // VARCHAR2(200) NOT NULL
        body: { type: DataTypes.STRING(1000), field: 'BODY' }, // VARCHAR2(1000) NOT NULL
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        readAt: { type: DataTypes.DATE, field: 'READ_AT' }, // TIMESTAMP(6)
      },
      { sequelize, modelName: 'InboxNotification', tableName: 'GRY_INBOX_NOTIFICATIONS', timestamps: false }
    );
  }
}

export default InboxNotification;
