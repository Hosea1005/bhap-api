import { DataTypes, Model } from 'sequelize';

/**
 * Tabel gry_scores. Dibuat dari skema database live; relasi ada di
 * models/index.js. Nama tabel/kolom ditulis HURUF BESAR karena Sequelize
 * mengutipnya ("NAME") dan Oracle membedakan huruf di nama berkutip.
 *
 * NOT NULL dan DEFAULT hanya dicatat di komentar: penjaganya tetap database
 * (DEFAULT seperti SYSTIMESTAMP harus diisi Oracle, bukan oleh Sequelize).
 */
class Score extends Model {
  /** @param {import('sequelize').Sequelize} sequelize */
  static initModel(sequelize) {
    return Score.init(
      {
        scoresId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, field: 'SCORES_ID' }, // NUMBER
        applicationsId: { type: DataTypes.INTEGER, field: 'APPLICATIONS_ID' }, // NUMBER NOT NULL
        score: { type: DataTypes.DOUBLE, field: 'SCORE' }, // NUMBER(5,2) NOT NULL
        riskTier: { type: DataTypes.STRING(10), field: 'RISK_TIER' }, // VARCHAR2(10) NOT NULL
        breakdownJson: { type: DataTypes.TEXT, field: 'BREAKDOWN_JSON' }, // CLOB NOT NULL
        ruleVersion: { type: DataTypes.STRING(20), field: 'RULE_VERSION' }, // VARCHAR2(20) NOT NULL
        calculatedAt: { type: DataTypes.DATE, field: 'CALCULATED_AT' }, // TIMESTAMP(6) NOT NULL DEFAULT SYSTIMESTAMP
      },
      { sequelize, modelName: 'Score', tableName: 'GRY_SCORES', timestamps: false }
    );
  }
}

export default Score;
