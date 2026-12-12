import BaseRepository from '../database/BaseRepository.js';
import { plain, parseJsonColumn } from '../database/mapper.js';
import { Score } from '../database/models/index.js';

const ATTRIBUTES = ['scoresId', 'applicationsId', 'score', 'riskTier', 'breakdownJson', 'ruleVersion', 'calculatedAt'];

class ScoreRepository {
  #db = new BaseRepository();

  async create({ applicationsId, score, riskTier, breakdown, ruleVersion }, tx) {
    const created = await this.#db.run(() =>
      Score.create(
        { applicationsId, score, riskTier, breakdownJson: JSON.stringify(breakdown), ruleVersion },
        BaseRepository.options(tx)
      )
    );
    return this.findById(created.scoresId, tx);
  }

  async findById(id, tx) {
    const row = await this.#db.run(() =>
      Score.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toScore(row) : null;
  }

  /**
   * Skor terbaru. Perhitungan ulang menambah baris baru, tidak menimpa:
   * riwayat skor adalah bagian dari jejak audit, dan pertanyaan "kenapa
   * pengajuan ini dapat 76" harus tetap bisa dijawab setelah bobot aturan
   * diubah.
   */
  async findLatestByApplication(applicationsId) {
    const row = await this.#db.run(() =>
      Score.findOne({
        attributes: ATTRIBUTES,
        where: { applicationsId },
        order: [['calculatedAt', 'DESC'], ['scoresId', 'DESC']],
        raw: true,
      })
    );
    return row ? toScore(row) : null;
  }
}

function toScore(row) {
  const r = plain(row);
  return {
    scoresId: r.scoresId,
    applicationsId: r.applicationsId,
    score: r.score,
    // risk_tier, bukan risk_level. Kolomnya memang bernama tier.
    riskTier: r.riskTier,
    ruleVersion: r.ruleVersion,
    calculatedAt: r.calculatedAt,
    // CLOB kembali sebagai string berkat fetchAsString di database/connection.js.
    breakdown: parseJsonColumn(r.breakdownJson, {}),
  };
}

export default ScoreRepository;
