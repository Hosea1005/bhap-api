import BaseRepository from '../database/BaseRepository.js';
import { plain, parseJsonColumn, toCamel } from '../database/mapper.js';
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

  /**
   * Jumlah keputusan "sudah disetujui" (APPROVED, AKAD_SCHEDULED, COMPLETED) dan REJECTED per tier risiko, memakai skor terakhir
   * setiap pengajuan. Dasar prediksi pengajuan (rules/approvalPrediction.js).
   *
   * Pengajuan tanpa skor (ditolak sebelum dokumen lengkap) tidak dihitung:
   * tier-nya tidak diketahui. Data UJI disaring, sama seperti dashboard.
   *
   * @returns {Promise<Record<string, {approved: number, rejected: number}>>}
   */
  async decisionStatsByTier() {
    const { rows } = await this.#db.read(
      `SELECT s.risk_tier AS risk_tier,
              COUNT(CASE WHEN a.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED') THEN 1 END) AS approved,
              COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END) AS rejected
         FROM gry_applications a
         JOIN gry_scores s
           ON s.applications_id = a.applications_id
          AND s.scores_id = (SELECT MAX(s2.scores_id) KEEP (DENSE_RANK LAST ORDER BY s2.calculated_at, s2.scores_id)
                               FROM gry_scores s2
                              WHERE s2.applications_id = a.applications_id)
        WHERE a.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED')
          AND a.application_number NOT LIKE 'UJI-%'
        GROUP BY s.risk_tier`
    );
    const stats = {};
    for (const row of rows ?? []) {
      const r = toCamel(row);
      stats[r.riskTier] = { approved: Number(r.approved ?? 0), rejected: Number(r.rejected ?? 0) };
    }
    return stats;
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
