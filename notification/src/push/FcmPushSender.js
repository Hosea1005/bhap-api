import { createSign } from 'node:crypto';

import PushSender from './PushSender.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Jawaban FCM yang berarti token ini tidak akan pernah berhasil: aplikasi
 * dihapus (UNREGISTERED / NOT_FOUND), token rusak (INVALID_ARGUMENT), atau
 * token milik proyek Firebase lain (SENDER_ID_MISMATCH). Selain ini (429, 5xx,
 * jaringan, atau PERMISSION_DENIED karena service account salah) dianggap
 * sementara, sehingga berakhir FAILED dan terlihat di gry_notifications.
 */
const PERMANENT = new Set(['UNREGISTERED', 'NOT_FOUND', 'INVALID_ARGUMENT', 'SENDER_ID_MISMATCH']);

const base64url = (value) => Buffer.from(value).toString('base64url');

/**
 * Firebase Cloud Messaging HTTP v1. Satu API untuk Android dan iOS (FCM yang
 * meneruskan ke APNs; kunci APNs dipasang di konsol Firebase, bukan di sini).
 *
 * Login memakai service account (OAuth2 JWT bearer) yang ditandatangani
 * node:crypto, jadi tidak perlu firebase-admin. Access token disimpan dan
 * dipakai ulang sampai 5 menit sebelum kedaluwarsa.
 *
 * Kunci privat service account tidak pernah dicatat ke log.
 */
class FcmPushSender extends PushSender {
  #account;
  #fetch;
  #now;
  #accessToken = null;
  #accessTokenExpiresAt = 0;

  /**
   * @param {{ project_id: string, client_email: string, private_key: string }} serviceAccount
   * @param {{ fetch?: typeof fetch, now?: () => number }} [options] untuk test
   */
  constructor(serviceAccount, { fetch: fetchImpl = globalThis.fetch, now = Date.now } = {}) {
    super();
    for (const key of ['project_id', 'client_email', 'private_key']) {
      if (!serviceAccount?.[key]) throw new Error(`Service account Firebase tidak memuat ${key}.`);
    }
    this.#account = serviceAccount;
    this.#fetch = fetchImpl;
    this.#now = now;
  }

  async send(targets, message) {
    const result = { sent: 0, invalid: [], failed: [] };
    if (targets.length === 0) return result;

    let accessToken;
    try {
      accessToken = await this.#getAccessToken();
    } catch (error) {
      // Tanpa login tidak ada yang terkirim; semua dianggap sementara.
      for (const t of targets) result.failed.push({ pushToken: t.pushToken, reason: `oauth: ${error.message}` });
      return result;
    }

    const outcomes = await Promise.all(targets.map((target) => this.#sendOne(target, message, accessToken)));
    targets.forEach((target, index) => {
      const outcome = outcomes[index];
      if (outcome.ok) result.sent += 1;
      else (outcome.permanent ? result.invalid : result.failed).push({ pushToken: target.pushToken, reason: outcome.reason });
    });
    return result;
  }

  /** Topik: satu pesan untuk semua pelanggan. Gagal apa pun dilempar (dicoba lagi). */
  async sendToTopic(topic, message) {
    const accessToken = await this.#getAccessToken();
    const outcome = await this.#post({ topic }, message, accessToken);
    if (!outcome.ok) throw new Error(`push topik ${topic} gagal: ${outcome.reason}`);
  }

  async #sendOne({ pushToken }, message, accessToken) {
    return this.#post({ token: pushToken }, message, accessToken);
  }

  /** @param {{ token: string } | { topic: string }} target */
  async #post(target, { title, body, data }, accessToken) {
    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.#account.project_id)}/messages:send`;
    const payload = {
      message: {
        ...target,
        notification: { title, body },
        // FCM hanya menerima string di data.
        data: Object.fromEntries(Object.entries(data ?? {}).map(([k, v]) => [k, String(v)])),
        android: { priority: 'high', notification: { sound: 'default' } },
        apns: { payload: { aps: { sound: 'default' } } },
      },
    };

    let response;
    try {
      response = await this.#fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      return { ok: false, permanent: false, reason: `jaringan: ${error.message}` };
    }
    if (response.ok) return { ok: true };

    const error = await response.json().catch(() => ({}));
    const status = error?.error?.status ?? `HTTP_${response.status}`;
    const fcmCode = error?.error?.details?.find((d) => d.errorCode)?.errorCode;
    // Access token ditolak (mis. dicabut): buang supaya retry login ulang.
    if (response.status === 401) this.#accessToken = null;
    const code = fcmCode ?? status;
    return { ok: false, permanent: PERMANENT.has(code), reason: `${code}: ${error?.error?.message ?? response.statusText}`.slice(0, 200) };
  }

  async #getAccessToken() {
    const nowMs = this.#now();
    if (this.#accessToken && nowMs < this.#accessTokenExpiresAt - 5 * 60_000) return this.#accessToken;

    const iat = Math.floor(nowMs / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(
      JSON.stringify({ iss: this.#account.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 })
    );
    const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(this.#account.private_key, 'base64url');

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
      throw new Error(`HTTP ${response.status} ${json.error ?? ''}`.trim());
    }
    this.#accessToken = json.access_token;
    this.#accessTokenExpiresAt = nowMs + Number(json.expires_in ?? 3600) * 1000;
    return this.#accessToken;
  }
}

export default FcmPushSender;
