import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_properties. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Property extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Property.init(
      {
        propertiesId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'PROPERTIES_ID' }, // NUMBER
        developersId: { type: DataTypes.INTEGER, field: 'DEVELOPERS_ID' }, // NUMBER NOT NULL
        name: { type: DataTypes.STRING(200), field: 'NAME' }, // VARCHAR2(200) NOT NULL
        price: { type: DataTypes.DOUBLE, field: 'PRICE' }, // NUMBER(15,2) NOT NULL
        address: { type: DataTypes.STRING(300), field: 'ADDRESS' }, // VARCHAR2(300)
        city: { type: DataTypes.STRING(100), field: 'CITY' }, // VARCHAR2(100) NOT NULL
        province: { type: DataTypes.STRING(100), field: 'PROVINCE' }, // VARCHAR2(100) NOT NULL
        description: { type: DataTypes.TEXT, field: 'DESCRIPTION' }, // CLOB
        status: { type: DataTypes.STRING(20), field: 'STATUS' }, // VARCHAR2(20) NOT NULL DEFAULT 'AVAILABLE'
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
        area: { type: DataTypes.STRING(100), field: 'AREA' }, // VARCHAR2(100)
        bedrooms: { type: DataTypes.INTEGER, field: 'BEDROOMS' }, // NUMBER(3)
        bathrooms: { type: DataTypes.INTEGER, field: 'BATHROOMS' }, // NUMBER(3)
        landArea: { type: DataTypes.INTEGER, field: 'LAND_AREA' }, // NUMBER(7)
        buildingArea: { type: DataTypes.INTEGER, field: 'BUILDING_AREA' }, // NUMBER(7)
        type: { type: DataTypes.STRING(10), field: 'TYPE' }, // VARCHAR2(10) NOT NULL DEFAULT 'RUMAH'
        // sql/15-property-detail.sql
        clusterTower: { type: DataTypes.STRING(100), field: 'CLUSTER_TOWER' }, // VARCHAR2(100)
        blockFloor: { type: DataTypes.STRING(50), field: 'BLOCK_FLOOR' }, // VARCHAR2(50)
        electricityWatt: { type: DataTypes.INTEGER, field: 'ELECTRICITY_WATT' }, // NUMBER(6)
        hasPdamLine: { type: DataTypes.INTEGER, field: 'HAS_PDAM_LINE' }, // NUMBER(1)
        hasPhoneLine: { type: DataTypes.INTEGER, field: 'HAS_PHONE_LINE' }, // NUMBER(1)
        certificateType: { type: DataTypes.STRING(10), field: 'CERTIFICATE_TYPE' }, // VARCHAR2(10)
        subsidyStatus: { type: DataTypes.STRING(12), field: 'SUBSIDY_STATUS' }, // VARCHAR2(12)
        // sql/16-fe-requests.sql
        unitQuota: { type: DataTypes.INTEGER, field: 'UNIT_QUOTA' }, // NUMBER(6), NULL = tanpa batas
        latitude: { type: DataTypes.DOUBLE, field: 'LATITUDE' }, // NUMBER(9,6)
        longitude: { type: DataTypes.DOUBLE, field: 'LONGITUDE' }, // NUMBER(9,6)
      },
      { sequelize, modelName: 'Property', tableName: 'GRY_PROPERTIES', timestamps: false }
    );
  }
}

export default Property;
