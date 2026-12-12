import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_applicant_identities. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class ApplicantIdentity extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return ApplicantIdentity.init(
      {
        appUsersId: { type: DataTypes.INTEGER, primaryKey: true, field: 'APP_USERS_ID' }, // NUMBER
        nik: { type: DataTypes.STRING(1000), field: 'NIK' }, // VARCHAR2(1000)
        ktpName: { type: DataTypes.STRING(1000), field: 'KTP_NAME' }, // VARCHAR2(1000)
        placeOfBirth: { type: DataTypes.STRING(1000), field: 'PLACE_OF_BIRTH' }, // VARCHAR2(1000)
        gender: { type: DataTypes.STRING(1000), field: 'GENDER' }, // VARCHAR2(1000)
        bloodType: { type: DataTypes.STRING(1000), field: 'BLOOD_TYPE' }, // VARCHAR2(1000)
        address: { type: DataTypes.STRING(1000), field: 'ADDRESS' }, // VARCHAR2(1000)
        rtRw: { type: DataTypes.STRING(1000), field: 'RT_RW' }, // VARCHAR2(1000)
        village: { type: DataTypes.STRING(1000), field: 'VILLAGE' }, // VARCHAR2(1000)
        district: { type: DataTypes.STRING(1000), field: 'DISTRICT' }, // VARCHAR2(1000)
        religion: { type: DataTypes.STRING(1000), field: 'RELIGION' }, // VARCHAR2(1000)
        maritalStatus: { type: DataTypes.STRING(1000), field: 'MARITAL_STATUS' }, // VARCHAR2(1000)
        occupation: { type: DataTypes.STRING(1000), field: 'OCCUPATION' }, // VARCHAR2(1000)
        nationality: { type: DataTypes.STRING(1000), field: 'NATIONALITY' }, // VARCHAR2(1000)
        ktpValidUntil: { type: DataTypes.STRING(1000), field: 'KTP_VALID_UNTIL' }, // VARCHAR2(1000)
        ktpExtractedAt: { type: DataTypes.DATE, field: 'KTP_EXTRACTED_AT' }, // TIMESTAMP(6)
        npwpNumber: { type: DataTypes.STRING(1000), field: 'NPWP_NUMBER' }, // VARCHAR2(1000)
        npwpName: { type: DataTypes.STRING(1000), field: 'NPWP_NAME' }, // VARCHAR2(1000)
        npwpExtractedAt: { type: DataTypes.DATE, field: 'NPWP_EXTRACTED_AT' }, // TIMESTAMP(6)
        createdAt: { type: DataTypes.DATE, field: 'CREATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
        updatedAt: { type: DataTypes.DATE, field: 'UPDATED_AT' }, // TIMESTAMP(6)
        birthDate: { type: DataTypes.STRING(1000), field: 'BIRTH_DATE' }, // VARCHAR2(1000)
      },
      { sequelize, modelName: 'ApplicantIdentity', tableName: 'GRY_APPLICANT_IDENTITIES', timestamps: false }
    );
  }
}

export default ApplicantIdentity;
