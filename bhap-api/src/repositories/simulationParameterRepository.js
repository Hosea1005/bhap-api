import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';

// Nama properti -> kolom. Nama kolom tidak pernah berasal dari input.
const COLUMNS = Object.freeze({
  dsrLimitPercent: 'dsr_limit_percent',
  dpMinPercent: 'dp_min_percent',
  dpMaxPercent: 'dp_max_percent',
  tenorMinMonths: 'tenor_min_months',
  tenorMaxMonths: 'tenor_max_months',
  minAgeYears: 'min_age_years',
  maxFileSizeBytes: 'max_file_size_bytes',
  previewDpPercent: 'preview_dp_percent',
  previewTenorMonths: 'preview_tenor_months',
  previewRatesId: 'preview_rates_id',
});

/** Satu baris konfigurasi di gry_simulation_parameters (12-handoff.sql). */
class SimulationParameterRepository {
  #db = new BaseRepository();

  async get(tx) {
    const result = await this.#db.read(
      `SELECT ${Object.values(COLUMNS).join(', ')}, updated_at
         FROM gry_simulation_parameters WHERE parameters_id = 1`,
      {},
      tx
    );
    return BaseRepository.first(result, (row) => {
      const r = toCamel(row);
      const out = { updatedAt: r.updatedAt };
      for (const key of Object.keys(COLUMNS)) out[key] = r[key] === null ? null : Number(r[key]);
      return out;
    });
  }

  /** @param {Partial<Record<keyof COLUMNS, number>>} changes */
  async update(changes, updatedBy, tx) {
    const keys = Object.keys(changes).filter((key) => COLUMNS[key]);
    const sets = keys.map((key) => `${COLUMNS[key]} = :${key}`);
    await this.#db.write(
      `UPDATE gry_simulation_parameters
          SET ${[...sets, 'updated_at = SYSTIMESTAMP', 'updated_by = :updatedBy'].join(', ')}
        WHERE parameters_id = 1`,
      { ...Object.fromEntries(keys.map((key) => [key, changes[key]])), updatedBy },
      tx
    );
  }
}

export default SimulationParameterRepository;
