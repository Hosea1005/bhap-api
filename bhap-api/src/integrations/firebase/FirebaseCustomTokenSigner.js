import { createSign } from 'node:crypto';

// Audience tetap untuk custom token Firebase Auth.
// https://firebase.google.com/docs/auth/admin/create-custom-tokens
const AUDIENCE =
  'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
// Batas Firebase: custom token berlaku paling lama satu jam.
const TTL_SECONDS = 3600;
const MAX_UID_LENGTH = 128;

const base64url = (value) => Buffer.from(value).toString('base64url');

/**
 * Custom token Firebase Auth, ditandatangani kunci privat service account.
 *
 * Pola yang sama dengan GoogleServiceAccountToken: node:crypto, tanpa
 * firebase-admin. Berbeda dengannya, tidak ada panggilan jaringan: token
 * ditukar sendiri oleh aplikasi lewat signInWithCustomToken.
 *
 * Kunci privat tidak pernah dicatat ke log.
 */
class FirebaseCustomTokenSigner {
  #account;
  #now;

  /**
   * @param {{ client_email: string, private_key: string }} serviceAccount
   * @param {{ now?: () => number }} [options]
   */
  constructor(serviceAccount, { now = Date.now } = {}) {
    for (const key of ['client_email', 'private_key']) {
      if (!serviceAccount?.[key]) throw new Error(`Service account Firebase tidak memuat ${key}.`);
    }
    this.#account = serviceAccount;
    this.#now = now;
  }

  /**
   * @param {{ uid: string, claims?: Record<string, unknown> }} input
   * @returns {string} JWT RS256
   */
  sign({ uid, claims }) {
    if (typeof uid !== 'string' || uid.length === 0 || uid.length > MAX_UID_LENGTH) {
      throw new Error(`uid Firebase harus 1-${MAX_UID_LENGTH} karakter.`);
    }
    const iat = Math.floor(this.#now() / 1000);
    const payload = {
      iss: this.#account.client_email,
      sub: this.#account.client_email,
      aud: AUDIENCE,
      iat,
      exp: iat + TTL_SECONDS,
      uid,
      ...(claims && { claims }),
    };
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const body = base64url(JSON.stringify(payload));
    const signature = createSign('RSA-SHA256')
      .update(`${header}.${body}`)
      .sign(this.#account.private_key, 'base64url');
    return `${header}.${body}.${signature}`;
  }
}

export { AUDIENCE as FIREBASE_CUSTOM_TOKEN_AUDIENCE };
export default FirebaseCustomTokenSigner;
