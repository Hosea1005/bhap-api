import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_notifications. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Notification extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Notification.init(
      {
        notificationsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'NOTIFICATIONS_ID' }, // NUMBER
        eventId: { type: DataTypes.STRING(36), field: 'EVENT_ID' }, // VARCHAR2(36) NOT NULL
        eventType: { type: DataTypes.STRING(100), field: 'EVENT_TYPE' }, // VARCHAR2(100) NOT NULL
        channel: { type: DataTypes.STRING(20), field: 'CHANNEL' }, // VARCHAR2(20) NOT NULL DEFAULT 'EMAIL'
        template: { type: DataTypes.STRING(50), field: 'TEMPLATE' }, // VARCHAR2(50) NOT NULL
        recipientUserId: { type: DataTypes.INTEGER, field: 'RECIPIENT_USER_ID' }, // NUMBER NOT NULL
        recipientEmail: { type: DataTypes.STRING(150), field: 'RECIPIENT_EMAIL' }, // VARCHAR2(150) NOT NULL
        subject: { type: DataTypes.STRING(200), field: 'SUBJECT' }, // VARCHAR2(200) NOT NULL
        referenceId: { type: DataTypes.STRING(50), field: 'REFERENCE_ID' }, // VARCHAR2(50)
        status: { type: DataTypes.STRING(20), field: 'STATUS' }, // VARCHAR2(20) NOT NULL DEFAULT 'PENDING'
        attempts: { type: DataTypes.INTEGER, field: 'ATTEMPTS' }, // NUMBER(5) NOT NULL DEFAULT 0
        lastError: { type: DataTypes.STRING(500), field: 'LAST_ERROR' }, // VARCHAR2(500)
        traceId: { type: DataTypes.STRING(64), field: 'TRACE_ID' }, // VARCHAR2(64)
        lockedUntil: { type: DataTypes.DATE, field: 'LOCKED_UNTIL' }, // TIMESTAMP(6)
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        sentAt: { type: DataTypes.DATE, field: 'SENT_AT' }, // TIMESTAMP(6)
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
      },
      { sequelize, modelName: 'Notification', tableName: 'GRY_NOTIFICATIONS', timestamps: false }
    );
  }
}

export default Notification;
