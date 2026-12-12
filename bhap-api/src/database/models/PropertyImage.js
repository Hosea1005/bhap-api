import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_property_images. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class PropertyImage extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return PropertyImage.init(
      {
        propertyImagesId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'PROPERTY_IMAGES_ID' }, // NUMBER
        propertiesId: { type: DataTypes.INTEGER, field: 'PROPERTIES_ID' }, // NUMBER NOT NULL
        url: { type: DataTypes.STRING(500), field: 'URL' }, // VARCHAR2(500) NOT NULL
        isPrimary: { type: DataTypes.INTEGER, field: 'IS_PRIMARY' }, // NUMBER(1) NOT NULL DEFAULT 0
        sortOrder: { type: DataTypes.INTEGER, field: 'SORT_ORDER' }, // NUMBER(3) NOT NULL DEFAULT 0
      },
      { sequelize, modelName: 'PropertyImage', tableName: 'GRY_PROPERTY_IMAGES', timestamps: false }
    );
  }
}

export default PropertyImage;
