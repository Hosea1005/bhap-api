import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_devices. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Device extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Device.init(
      {
        devicesId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'DEVICES_ID' }, // NUMBER
        appUsersId: { type: DataTypes.INTEGER, field: 'APP_USERS_ID' }, // NUMBER NOT NULL
        pushToken: { type: DataTypes.STRING(512), field: 'PUSH_TOKEN' }, // VARCHAR2(512) NOT NULL
        platform: { type: DataTypes.STRING(10), field: 'PLATFORM' }, // VARCHAR2(10) NOT NULL
        registeredAt: { type: DataTypes.DATE, field: 'REGISTERED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
      },
      { sequelize, modelName: 'Device', tableName: 'GRY_DEVICES', timestamps: false }
    );
  }
}

export default Device;
