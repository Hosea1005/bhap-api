import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { AppConfirmation } from '../database/models/index.js';
import { Op, now, literal } from '../database/sql.js';

const ATTRIBUTES = ['confirmationId', 'applicationsId', 'channel', 'status', 'createdAt', 'expiresAt', 'decidedAt'];

// Jam database sebagai TIMESTAMP tanpa zona, sebanding dengan kolom expires_at.
const DB_NOW = 'CAST(SYSTIMESTAMP AS TIMESTAMP)';

function toConfirmation(row) {
  const r = plain(row);
  return {
    confirmationId: r.confirmationId,
    applicationsId: r.applicationsId,
    channel: r.channel,
    status: r.status,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    decidedAt: r.decidedAt ?? null,
  };
}

/** Konfirmasi pengajuan di wondr (gry_app_confirmations, I4/I5). */
class ConfirmationRepository {
  #db = new BaseRepository();

  async create({ confirmationId, applicationsId, channel, status, ttlSeconds }, tx) {
    // ttlSeconds berasal dari konfigurasi server, bukan dari klien; Number()
    // memastikan yang masuk ke ekspresi SQL hanya angka.
    const ttl = Number(ttlSeconds);
    if (!Number.isFinite(ttl)) throw new Error(`ttlSeconds tidak valid: ${ttlSeconds}`);

    await this.#db.run(() =>
      AppConfirmation.create(
        {
          confirmationId,
          applicationsId,
          channel,
          status,
          expiresAt: literal(`SYSTIMESTAMP + NUMTODSINTERVAL(${ttl}, 'SECOND')`),
          decidedAt: status === 'PENDING' ? null : now(),
        },
        BaseRepository.options(tx)
      )
    );
    return this.findById(confirmationId, tx);
  }

  async findById(confirmationId, tx) {
    const row = await this.#db.run(() =>
      AppConfirmation.findByPk(confirmationId, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toConfirmation(row) : null;
  }

  /** PENDING yang sudah lewat expires_at (jam database) menjadi EXPIRED. */
  async expireDue(applicationsId, tx) {
    await this.#db.run(() =>
      AppConfirmation.update(
        { status: 'EXPIRED', decidedAt: literal('EXPIRES_AT') },
        {
          where: { applicationsId, status: 'PENDING', expiresAt: { [Op.lte]: literal(DB_NOW) } },
          ...BaseRepository.options(tx),
        }
      )
    );
  }

  /** Setujui semua permintaan yang masih PENDING dan belum kedaluwarsa. */
  async approvePending(applicationsId, tx) {
    await this.#db.run(() =>
      AppConfirmation.update(
        { status: 'APPROVED', decidedAt: now() },
        {
          where: { applicationsId, status: 'PENDING', expiresAt: { [Op.gt]: literal(DB_NOW) } },
          ...BaseRepository.options(tx),
        }
      )
    );
  }
}

export default ConfirmationRepository;
