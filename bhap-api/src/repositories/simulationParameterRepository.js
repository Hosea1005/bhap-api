import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { SimulationParameter } from '../database/models/index.js';
import { now } from '../database/sql.js';

// Atribut yang boleh dibaca/diubah. Nama atribut tidak pernah berasal dari input.
const FIELDS = Object.freeze([
  'dsrLimitPercent',
  'dpMinPercent',
  'dpMaxPercent',
  'tenorMinMonths',
  'tenorMaxMonths',
  'minAgeYears',
  'maxFileSizeBytes',
  'previewDpPercent',
  'previewTenorMonths',
  'previewRatesId',
]);

// Satu-satunya baris konfigurasi.
const SINGLE_ROW = { parametersId: 1 };

/** Satu baris konfigurasi di gry_simulation_parameters (12-handoff.sql). */
class SimulationParameterRepository {
  #db = new BaseRepository();

  async get(tx) {
    const row = await this.#db.run(() =>
      SimulationParameter.findOne({
        attributes: [...FIELDS, 'updatedAt'],
        where: SINGLE_ROW,
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    if (!row) return null;
    const r = plain(row);
    const out = { updatedAt: r.updatedAt };
    for (const key of FIELDS) out[key] = r[key] === null ? null : Number(r[key]);
    return out;
  }

  /** @param {Partial<Record<string, number>>} changes */
  async update(changes, updatedBy, tx) {
    const values = Object.fromEntries(FIELDS.filter((key) => key in changes).map((key) => [key, changes[key]]));
    await this.#db.run(() =>
      SimulationParameter.update(
        { ...values, updatedAt: now(), updatedBy },
        { where: SINGLE_ROW, ...BaseRepository.options(tx) }
      )
    );
  }
}

export default SimulationParameterRepository;
