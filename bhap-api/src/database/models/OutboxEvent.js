import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_outbox_events. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class OutboxEvent extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return OutboxEvent.init(
      {
        outboxEventsId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'OUTBOX_EVENTS_ID' }, // NUMBER
        eventId: { type: DataTypes.STRING(36), field: 'EVENT_ID' }, // VARCHAR2(36) NOT NULL
        eventType: { type: DataTypes.STRING(100), field: 'EVENT_TYPE' }, // VARCHAR2(100) NOT NULL
        payload: { type: DataTypes.TEXT, field: 'PAYLOAD' }, // CLOB NOT NULL
        traceId: { type: DataTypes.STRING(64), field: 'TRACE_ID' }, // VARCHAR2(64)
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        publishedAt: { type: DataTypes.DATE, field: 'PUBLISHED_AT' }, // TIMESTAMP(6)
        attempts: { type: DataTypes.INTEGER, field: 'ATTEMPTS' }, // NUMBER(5) NOT NULL DEFAULT 0
        lastError: { type: DataTypes.STRING(500), field: 'LAST_ERROR' }, // VARCHAR2(500)
      },
      { sequelize, modelName: 'OutboxEvent', tableName: 'GRY_OUTBOX_EVENTS', timestamps: false }
    );
  }
}

export default OutboxEvent;
