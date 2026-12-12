import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_property_facilities. Dibuat oleh sql/15-property-detail.sql; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class PropertyFacility extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return PropertyFacility.init(
      {
        propertyFacilitiesId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'PROPERTY_FACILITIES_ID' }, // NUMBER
        propertiesId: { type: DataTypes.INTEGER, field: 'PROPERTIES_ID' }, // NUMBER NOT NULL
        name: { type: DataTypes.STRING(100), field: 'NAME' }, // VARCHAR2(100) NOT NULL, UNIQUE (PROPERTIES_ID, NAME)
        sortOrder: { type: DataTypes.INTEGER, field: 'SORT_ORDER' }, // NUMBER(3) NOT NULL DEFAULT 0
      },
      { sequelize, modelName: 'PropertyFacility', tableName: 'GRY_PROPERTY_FACILITIES', timestamps: false }
    );
  }
}

export default PropertyFacility;
