import { NotFoundError } from '../errors/index.js';
import { AUDIT_ENTITY } from '../constants.js';
import { assertTenorRange } from './shared/assertTenorRange.js';
import { auditChanges } from './shared/audit.js';
import { wibDatePlusDays } from './shared/views.js';

const AUDITED_FIELDS = Object.freeze([
  'rateName',
  'interestRate',
  'fixedPeriodMonths',
  'minTenorMonths',
  'maxTenorMonths',
  'isActive',
]);

class RateService {
  /**
   * @param {{
   *   rates: import('../repositories/rateRepository.js').default,
   *   auditLogs?: import('../repositories/auditLogRepository.js').default,
   *   unitOfWork?: import('../database/UnitOfWork.js').default
   * }} deps
   */
  constructor({ rates, auditLogs, unitOfWork }) {
    this.rates = rates;
    this.auditLogs = auditLogs;
    this.unitOfWork = unitOfWork;
  }

  /**
   * G1. Produk yang sudah dicabut hanya boleh dilihat ADMIN. Produk yang
   * effective_date-nya belum tiba (tanggal WIB) belum ditawarkan; ADMIN
   * melihatnya lewat includeInactive=true.
   */
  async listRates({ includeInactive, actor }) {
    const all = Boolean(actor?.isAdmin()) && Boolean(includeInactive);
    return this.rates.list({ includeInactive: all, effectiveBefore: all ? undefined : wibDatePlusDays(1) });
  }

  async getRate({ id }) {
    const found = await this.rates.findById(id);
    if (!found) throw new NotFoundError('Produk bunga tidak ditemukan.');
    return found;
  }

  /**
   * G2. Tercatat di audit (P1). effectiveDate kosong = tanggal WIB hari ini,
   * bukan DEFAULT SYSDATE: SYSDATE ikut menyimpan jam dan memakai zona waktu
   * server database, sehingga produk baru bisa tidak tampil sampai besok.
   */
  async createRate({ actor, ...data }) {
    assertTenorRange(data.minTenorMonths, data.maxTenorMonths);
    data.effectiveDate ??= wibDatePlusDays(0);
    return this.#inTx(async (tx) => {
      const rate = await this.rates.create(data, tx);
      await auditChanges(this.auditLogs, {
        entityType: AUDIT_ENTITY.RATE,
        entityId: rate.ratesId,
        before: {},
        after: rate,
        fields: AUDITED_FIELDS,
        actor,
        tx,
      });
      return rate;
    });
  }

  /** G3. Setiap field yang berubah dicatat satu baris audit. */
  async updateRate({ id, actor, ...patch }) {
    const current = await this.rates.findById(id);
    if (!current) throw new NotFoundError('Produk bunga tidak ditemukan.');

    // Diperiksa terhadap nilai gabungan: PATCH yang hanya mengubah min_tenor
    // tetap bisa membuatnya melewati max_tenor lama.
    assertTenorRange(
      patch.minTenorMonths ?? current.minTenorMonths,
      patch.maxTenorMonths ?? current.maxTenorMonths
    );

    // interestRate yang berubah tidak menyentuh pengajuan berjalan: nilainya
    // sudah dibekukan di interest_rate_snapshot.
    return this.#inTx(async (tx) => {
      const updated = await this.rates.update(id, patch, tx);
      await auditChanges(this.auditLogs, {
        entityType: AUDIT_ENTITY.RATE,
        entityId: Number(id),
        before: current,
        after: updated,
        fields: AUDITED_FIELDS.filter((field) => patch[field] !== undefined),
        actor,
        tx,
      });
      return updated;
    });
  }

  #inTx(work) {
    return this.unitOfWork ? this.unitOfWork.run(work) : work(undefined);
  }
}

export default RateService;
