import { DEFAULT_SIMULATION_PARAMETERS, AUDIT_ENTITY } from '../constants.js';
import { BusinessRuleError, NotFoundError, ValidationError } from '../errors/index.js';

// Bentuk G4 (previewAssumption bersarang) <-> kunci datar di repository.
const PREVIEW_KEYS = Object.freeze({
  dpPercent: 'previewDpPercent',
  tenorMonths: 'previewTenorMonths',
  ratesId: 'previewRatesId',
});

const FLAT_KEYS = Object.freeze([
  'dsrLimitPercent',
  'dpMinPercent',
  'dpMaxPercent',
  'tenorMinMonths',
  'tenorMaxMonths',
  'minAgeYears',
  'maxFileSizeBytes',
]);

/**
 * Satu set aturan simulasi dan pengajuan (G4/G5): batas DSR, rentang DP dan
 * tenor, umur minimum, ukuran file, dan asumsi pratinjau harga katalog.
 *
 * Satu sumber untuk semua: simulasi, pengajuan, scoring, unggah dokumen, dan
 * katalog membaca angka yang sama. Sebelumnya batas DSR berasal dari env
 * (35%) sementara frontend memakai 40% -- nasabah bisa dinyatakan mampu di
 * aplikasi lalu ditahan HIGH oleh skor.
 *
 * Dibaca di hampir setiap request, jadi disimpan sebentar di memori. Perubahan
 * lewat G5 langsung membuang cache; instance lain menyusul paling lama
 * cacheMs kemudian.
 */
class SimulationParameterService {
  /**
   * @param {{
   *   parameters: import('../repositories/simulationParameterRepository.js').default,
   *   auditLogs?: import('../repositories/auditLogRepository.js').default,
   *   rates?: import('../repositories/rateRepository.js').default,
   *   unitOfWork?: import('../database/UnitOfWork.js').default,
   *   cacheMs?: number,
   *   now?: () => number
   * }} deps
   */
  constructor({ parameters, auditLogs, rates, unitOfWork, cacheMs = 30_000, now = Date.now }) {
    this.parameters = parameters;
    this.auditLogs = auditLogs;
    this.rates = rates;
    this.unitOfWork = unitOfWork;
    this.cacheMs = cacheMs;
    this.now = now;
    this.cache = null;
  }

  /** Bentuk datar untuk dipakai service lain. */
  async get() {
    if (this.cache && this.now() - this.cache.at < this.cacheMs) return this.cache.value;
    const row = await this.parameters.get();
    const value = { ...DEFAULT_SIMULATION_PARAMETERS, updatedAt: null, ...stripNulls(row) };
    this.cache = { at: this.now(), value };
    return value;
  }

  /** Bentuk G4. */
  async getSimulationParameters() {
    return toPublic(await this.get());
  }

  /**
   * G5. Hanya field yang dikirim yang berubah; setiap field yang nilainya
   * berbeda dicatat satu baris audit.
   */
  async updateSimulationParameters({ actor, changes, reason }) {
    const flat = flatten(changes);
    const current = await this.get();
    const next = { ...current, ...flat };

    if (!(next.dpMinPercent < next.dpMaxPercent)) {
      throw new ValidationError('DP minimum harus lebih kecil dari DP maksimum.', [
        { field: 'dpMinPercent', issue: 'custom', message: 'DP minimum harus lebih kecil dari DP maksimum.' },
      ]);
    }
    if (next.tenorMinMonths > next.tenorMaxMonths) {
      throw new ValidationError('Tenor minimum tidak boleh lebih besar dari tenor maksimum.', [
        { field: 'tenorMinMonths', issue: 'custom', message: 'Tenor minimum tidak boleh lebih besar dari tenor maksimum.' },
      ]);
    }
    if (next.previewDpPercent < next.dpMinPercent || next.previewDpPercent > next.dpMaxPercent) {
      throw new BusinessRuleError('DP pratinjau harus berada di rentang DP minimum dan maksimum.');
    }
    if (flat.previewRatesId !== undefined && this.rates) {
      const rate = await this.rates.findById(flat.previewRatesId);
      if (!rate) throw new NotFoundError('Produk bunga tidak ditemukan.');
    }

    const changed = Object.keys(flat).filter((key) => Number(flat[key]) !== Number(current[key]));
    if (changed.length > 0) {
      await this.unitOfWork.run(async (tx) => {
        await this.parameters.update(
          Object.fromEntries(changed.map((key) => [key, flat[key]])),
          actor.appUsersId,
          tx
        );
        await this.auditLogs?.createMany(
          changed.map((key) => ({
            entityType: AUDIT_ENTITY.SIMULATION_PARAMETER,
            entityId: 1,
            field: publicFieldName(key),
            oldValue: current[key],
            newValue: flat[key],
          })),
          { changedBy: actor.appUsersId, reason },
          tx
        );
      });
      this.cache = null;
    }
    return this.getSimulationParameters();
  }
}

function stripNulls(row) {
  if (!row) return {};
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== undefined));
}

function flatten(changes = {}) {
  const flat = {};
  for (const key of FLAT_KEYS) if (changes[key] !== undefined) flat[key] = changes[key];
  for (const [nested, key] of Object.entries(PREVIEW_KEYS)) {
    if (changes.previewAssumption?.[nested] !== undefined) flat[key] = changes.previewAssumption[nested];
  }
  return flat;
}

function publicFieldName(key) {
  const nested = Object.entries(PREVIEW_KEYS).find(([, flat]) => flat === key)?.[0];
  return nested ? `previewAssumption.${nested}` : key;
}

function toPublic(p) {
  return {
    dsrLimitPercent: p.dsrLimitPercent,
    dpMinPercent: p.dpMinPercent,
    dpMaxPercent: p.dpMaxPercent,
    tenorMinMonths: p.tenorMinMonths,
    tenorMaxMonths: p.tenorMaxMonths,
    minAgeYears: p.minAgeYears,
    maxFileSizeBytes: p.maxFileSizeBytes,
    previewAssumption: {
      dpPercent: p.previewDpPercent,
      tenorMonths: p.previewTenorMonths,
      ratesId: p.previewRatesId,
    },
    updatedAt: p.updatedAt,
  };
}

/** Untuk test dan service yang belum disambungkan ke database. */
function staticParameters(overrides = {}) {
  const value = { ...DEFAULT_SIMULATION_PARAMETERS, updatedAt: null, ...overrides };
  return { get: async () => value };
}

export { staticParameters, toPublic as toPublicParameters };
export default SimulationParameterService;
