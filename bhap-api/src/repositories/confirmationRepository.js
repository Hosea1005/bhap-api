import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';

function toConfirmation(row) {
  const r = toCamel(row);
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
    await this.#db.write(
      `INSERT INTO gry_app_confirmations
         (confirmation_id, applications_id, channel, status, expires_at, decided_at)
       VALUES (:confirmationId, :applicationsId, :channel, :status,
               SYSTIMESTAMP + NUMTODSINTERVAL(:ttl, 'SECOND'),
               CASE WHEN :status = 'PENDING' THEN NULL ELSE SYSTIMESTAMP END)`,
      { confirmationId, applicationsId, channel, status, ttl: ttlSeconds },
      tx
    );
    return this.findById(confirmationId, tx);
  }

  async findById(confirmationId, tx) {
    const result = await this.#db.read(
      `SELECT confirmation_id, applications_id, channel, status, created_at, expires_at, decided_at
         FROM gry_app_confirmations WHERE confirmation_id = :confirmationId`,
      { confirmationId },
      tx
    );
    return BaseRepository.first(result, toConfirmation);
  }

  /** PENDING yang sudah lewat expires_at (jam database) menjadi EXPIRED. */
  async expireDue(applicationsId, tx) {
    await this.#db.write(
      `UPDATE gry_app_confirmations
          SET status = 'EXPIRED', decided_at = expires_at
        WHERE applications_id = :applicationsId
          AND status = 'PENDING'
          AND expires_at <= CAST(SYSTIMESTAMP AS TIMESTAMP)`,
      { applicationsId },
      tx
    );
  }

  /** Setujui semua permintaan yang masih PENDING dan belum kedaluwarsa. */
  async approvePending(applicationsId, tx) {
    await this.#db.write(
      `UPDATE gry_app_confirmations
          SET status = 'APPROVED', decided_at = SYSTIMESTAMP
        WHERE applications_id = :applicationsId
          AND status = 'PENDING'
          AND expires_at > CAST(SYSTIMESTAMP AS TIMESTAMP)`,
      { applicationsId },
      tx
    );
  }
}

export default ConfirmationRepository;
