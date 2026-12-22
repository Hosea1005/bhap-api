import { createSign } from 'node:crypto';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REQUEST_TIMEOUT_MS = 10_000;

const base64url = (value) => Buffer.from(value).toString('base64url');

/**
 * Access token Google (OAuth2 JWT bearer) dari service account Firebase.
 *
 * Ditandatangani node:crypto, jadi tidak perlu firebase-admin. Pola yang sama
 * dengan FcmPushSender di notification-service. Token disimpan dan dipakai
 * ulang sampai 5 menit sebelum kedaluwarsa.
 *
 * Kunci privat service account tidak pernah dicatat ke log.
 */
class GoogleServiceAccountToken {
  #account;
  #scope;
  #fetch;
  #now;
  #token = null;
  #expiresAt = 0;

  /**
   * @param {{ client_email: string, private_key: string }} serviceAccount
   * @param {{ scope: string, fetch?: typeof fetch, now?: () => number }} options
   */
  constructor(serviceAccount, { scope, fetch: fetchImpl = globalThis.fetch, now = Date.now }) {
    for (const key of ['client_email', 'private_key']) {
      if (!serviceAccount?.[key]) throw new Error(`Service account Firebase tidak memuat ${key}.`);
    }
    this.#account = serviceAccount;
    this.#scope = scope;
    this.#fetch = fetchImpl;
    this.#now = now;
  }

  async get() {
    const nowMs = this.#now();
    if (this.#token && nowMs < this.#expiresAt - 5 * 60_000) return this.#token;

    const iat = Math.floor(nowMs / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(
      JSON.stringify({ iss: this.#account.client_email, scope: this.#scope, aud: TOKEN_URL, iat, exp: iat + 3600 })
    );
    const signature = createSign('RSA-SHA256')
      .update(`${header}.${claims}`)
      .sign(this.#account.private_key, 'base64url');

    const response = await this.#fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok || !json.access_token) {
      throw new Error(`login Google gagal: HTTP ${response.status} ${json.error ?? ''}`.trim());
    }
    this.#token = json.access_token;
    this.#expiresAt = nowMs + Number(json.expires_in ?? 3600) * 1000;
    return this.#token;
  }

  /** Token ditolak server (mis. dicabut): login ulang di permintaan berikutnya. */
  reset() {
    this.#token = null;
  }
}

export default GoogleServiceAccountToken;
