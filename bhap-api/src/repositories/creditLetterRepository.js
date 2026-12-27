import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { CreditLetter } from '../database/models/index.js';

const ATTRIBUTES = [
  'creditLettersId', 'applicationsId', 'letterNumber', 'version', 'storagePath',
  'akadSchedulesId', 'generatedBy', 'generatedAt',
];

/** gry_credit_letters (sql/20). Versi lama tetap tersimpan sebagai arsip. */
class CreditLetterRepository {
  #db = new BaseRepository();

  /** Versi terbaru, atau null bila SPK belum terbit. */
  async findLatest(applicationsId, tx) {
    const row = await this.#db.run(() =>
      CreditLetter.findOne({
        attributes: ATTRIBUTES,
        where: { applicationsId },
        order: [['version', 'DESC']],
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return row ? plain(row) : null;
  }

  /**
   * Pelanggaran uq_gry_credit_letters_ver (dua penerbitan versi yang sama
   * bersamaan) dilempar ulang sebagai ConflictError oleh BaseRepository dan
   * membatalkan transaksinya.
   */
  async create({ applicationsId, letterNumber, version, storagePath, akadSchedulesId, generatedBy }, tx) {
    await this.#db.run(() =>
      CreditLetter.create(
        { applicationsId, letterNumber, version, storagePath, akadSchedulesId, generatedBy },
        BaseRepository.options(tx)
      )
    );
  }
}

export default CreditLetterRepository;
