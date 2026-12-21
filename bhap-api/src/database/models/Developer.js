import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_developers. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Developer extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Developer.init(
      {
        developersId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'DEVELOPERS_ID' }, // NUMBER
        name: { type: DataTypes.STRING(150), field: 'NAME' }, // VARCHAR2(150) NOT NULL
        contactPerson: { type: DataTypes.STRING(150), field: 'CONTACT_PERSON' }, // VARCHAR2(150)
        phone: { type: DataTypes.STRING(25), field: 'PHONE' }, // VARCHAR2(25)
        isActive: { type: DataTypes.INTEGER, field: 'IS_ACTIVE' }, // NUMBER(1) NOT NULL DEFAULT 1
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        email: { type: DataTypes.STRING(150), field: 'EMAIL' }, // VARCHAR2(150)
        address: { type: DataTypes.STRING(300), field: 'ADDRESS' }, // VARCHAR2(300)
        pksValidUntil: { type: DataTypes.DATE, field: 'PKS_VALID_UNTIL' }, // DATE
        description: { type: DataTypes.STRING(2000), field: 'DESCRIPTION' }, // VARCHAR2(2000 CHAR)
        logoKey: { type: DataTypes.STRING(500), field: 'LOGO_KEY' }, // VARCHAR2(500)
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
      },
      { sequelize, modelName: 'Developer', tableName: 'GRY_DEVELOPERS', timestamps: false }
    );
  }
}

export default Developer;
