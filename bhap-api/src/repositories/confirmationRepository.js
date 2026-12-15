import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { AppConfirmation } from '../database/models/index.js';
import { Op, now, literal } from '../database/sql.js';

const ATTRIBUTES = ['confirmationId', 'applicationsId', 'appUsersId', 'channel', 'status', 'createdAt', 'expiresAt', 'decidedAt'];

// Jam database sebagai TIMESTAMP tanpa zona, sebanding dengan kolom expires_at.
const DB_NOW = 'CAST(SYSTIMESTAMP AS TIMESTAMP)';

function toConfirmation(row) {
  const r = plain(row);
  return {
    confirmationId: r.confirmationId,
    applicationsId: r.applicationsId ?? null,
    appUsersId: r.appUsersId,
    channel: r.channel,
    status: r.status,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    decidedAt: r.decidedAt ?? null,
  };
}

/**
 * Konfirmasi pengajuan di wondr (gry_app_confirmations).
 *
 * I4/I5: konfirmasi untuk pengajuan yang sudah ada (applications_id terisi).
 * B1   : konfirmasi SEBELUM pengajuan (applications_id NULL), lalu dipakai
 *        POST /applications lewat consume() yang mengisi applications_id.
 */
class ConfirmationRepository {
  #db = new BaseRepository();

  async create({ confirmationId, applicationsId = null, appUsersId, channel, status, ttlSeconds }, tx) {
    // ttlSeconds berasal dari konfigurasi server, bukan dari klien; Number()
    // memastikan yang masuk ke ekspresi SQL hanya angka.
    const ttl = Number(ttlSeconds);
    if (!Number.isFinite(ttl)) throw new Error(`ttlSeconds tidak valid: ${ttlSeconds}`);

    await this.#db.run(() =>
      AppConfirmation.create(
        {
          confirmationId,
          applicationsId,
          appUsersId,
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

  /** B1: PENDING milik nasabah (belum dipakai pengajuan) yang lewat expires_at -> EXPIRED. */
  async expireDueForUser(appUsersId, tx) {
    await this.#db.run(() =>
      AppConfirmation.update(
        { status: 'EXPIRED', decidedAt: literal('EXPIRES_AT') },
        {
          where: {
            appUsersId,
            applicationsId: null,
            status: 'PENDING',
            expiresAt: { [Op.lte]: literal(DB_NOW) },
          },
          ...BaseRepository.options(tx),
        }
      )
    );
  }

  /** B1: setujui permintaan PENDING milik nasabah yang belum dipakai dan belum kedaluwarsa. */
  async approvePendingForUser(appUsersId, tx) {
    await this.#db.run(() =>
      AppConfirmation.update(
        { status: 'APPROVED', decidedAt: now() },
        {
          where: {
            appUsersId,
            applicationsId: null,
            status: 'PENDING',
            expiresAt: { [Op.gt]: literal(DB_NOW) },
          },
          ...BaseRepository.options(tx),
        }
      )
    );
  }

  /**
   * B1: pakai konfirmasi APPROVED untuk pengajuan baru. UPDATE bersyarat:
   * hanya milik nasabah itu, belum pernah dipakai, dan disetujui paling lama
   * useWindowSeconds lalu (jam database). Mengembalikan jumlah baris (0 atau 1).
   */
  async consume({ confirmationId, appUsersId, applicationsId, useWindowSeconds }, tx) {
    const window = Number(useWindowSeconds);
    if (!Number.isFinite(window)) throw new Error(`useWindowSeconds tidak valid: ${useWindowSeconds}`);
    const [count] = await this.#db.run(() =>
      AppConfirmation.update(
        { applicationsId },
        {
          where: {
            confirmationId,
            appUsersId,
            applicationsId: null,
            status: 'APPROVED',
            decidedAt: { [Op.gt]: literal(`${DB_NOW} - NUMTODSINTERVAL(${window}, 'SECOND')`) },
          },
          ...BaseRepository.options(tx),
        }
      )
    );
    return count;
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
