'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const { toCamel, parseJsonColumn, outNumber } = require('../../database/oracle/mapper');
const { ScoreRepository } = require('../../../domain/repositories');

class OracleScoreRepository extends ScoreRepository {
  #db = new BaseRepository();

  async create({ applicationsId, score, riskTier, breakdown, ruleVersion }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_scores
         (applications_id, score, risk_tier, breakdown_json, rule_version)
       VALUES (:applicationsId, :score, :riskTier, :breakdownJson, :ruleVersion)
       RETURNING scores_id INTO :id`,
      {
        applicationsId,
        score,
        riskTier,
        breakdownJson: JSON.stringify(breakdown),
        ruleVersion,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT scores_id, applications_id, score, risk_tier, breakdown_json,
              rule_version, calculated_at
         FROM gry_scores WHERE scores_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toScore);
  }

  /**
   * Skor terbaru. Perhitungan ulang menambah baris baru, tidak menimpa:
   * riwayat skor adalah bagian dari jejak audit, dan pertanyaan "kenapa
   * pengajuan ini dapat 76" harus tetap bisa dijawab setelah bobot aturan
   * diubah.
   */
  async findLatestByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT scores_id, applications_id, score, risk_tier, breakdown_json,
              rule_version, calculated_at
         FROM gry_scores
        WHERE applications_id = :applicationsId
        ORDER BY calculated_at DESC, scores_id DESC
        FETCH FIRST 1 ROWS ONLY`,
      { applicationsId }
    );
    return BaseRepository.first(result, toScore);
  }
}

function toScore(row) {
  const r = toCamel(row);
  return {
    scoresId: r.scoresId,
    applicationsId: r.applicationsId,
    score: r.score,
    // risk_tier, bukan risk_level. Kolomnya memang bernama tier.
    riskTier: r.riskTier,
    ruleVersion: r.ruleVersion,
    calculatedAt: r.calculatedAt,
    // CLOB sudah kembali sebagai string berkat fetchAsString di database/oracle/connection.js.
    breakdown: parseJsonColumn(r.breakdownJson, {}),
  };
}

module.exports = OracleScoreRepository;
