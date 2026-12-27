import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_credit_letters (sql/20-role-pemutus-adk.sql). Arsip PDF SPK:
 * nomor tetap per pengajuan, versi naik setiap jadwal akad berubah.
 */
class CreditLetter extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return CreditLetter.init(
      {
        creditLettersId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'CREDIT_LETTERS_ID' }, // NUMBER
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER NOT NULL
        letterNumber: { type: DataTypes.STRING(30), field: 'LETTER_NUMBER' }, // VARCHAR2(30) NOT NULL
        version: { type: DataTypes.INTEGER, field: 'VERSION' }, // NUMBER(4) NOT NULL
        storagePath: { type: DataTypes.STRING(500), field: 'STORAGE_PATH' }, // VARCHAR2(500) NOT NULL
        akadSchedulesId: { type: DataTypes.INTEGER, field: 'AKAD_SCHEDULES_ID' }, // NUMBER NOT NULL
        generatedBy: { type: DataTypes.INTEGER, field: 'GENERATED_BY' }, // NUMBER NOT NULL
        generatedAt: { type: DataTypes.DATE, field: 'GENERATED_AT' }, // TIMESTAMP NOT NULL DEFAULT SYSTIMESTAMP
      },
      { sequelize, modelName: 'CreditLetter', tableName: 'GRY_CREDIT_LETTERS', timestamps: false }
    );
  }
}

export default CreditLetter;
