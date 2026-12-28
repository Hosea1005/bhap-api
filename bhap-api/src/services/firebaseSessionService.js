import { ServiceUnavailableError } from '../errors/index.js';

/**
 * Sesi Firebase untuk nasabah yang sudah login BHAP (favorit web dan mobile).
 *
 * UID Firebase diturunkan dari id akun BHAP, bukan dari perangkat, sehingga
 * HP dan web milik akun yang sama melihat dokumen favorit yang sama. Awalan
 * lingkungan (local, prod, ...) memisahkan akun bernomor sama di database
 * yang berbeda, karena semua lingkungan memakai proyek Firebase yang sama.
 *
 * Claim bhapUserId dipakai firestore.rules untuk memeriksa field userId.
 */
class FirebaseSessionService {
  #signer;
  #uidPrefix;

  /**
   * @param {{
   *   signer: { sign(input: { uid: string, claims?: object }): string } | null,
   *   uidPrefix: string | null
   * }} deps
   */
  constructor({ signer, uidPrefix }) {
    this.#signer = signer;
    this.#uidPrefix = uidPrefix;
  }

  /** @param {{ actor: { appUsersId: number|string } }} input */
  async createCustomToken({ actor }) {
    if (!this.#signer || !this.#uidPrefix) {
      throw new ServiceUnavailableError(
        'Sinkron favorit belum dikonfigurasi (FIREBASE_SERVICE_ACCOUNT_FILE dan FIREBASE_UID_PREFIX).'
      );
    }
    const bhapUserId = String(actor.appUsersId);
    const uid = `${this.#uidPrefix}_${bhapUserId}`;
    const token = this.#signer.sign({ uid, claims: { bhapUserId } });
    return { token, uid };
  }
}

export default FirebaseSessionService;
