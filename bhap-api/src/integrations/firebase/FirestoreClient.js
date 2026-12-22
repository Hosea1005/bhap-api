/**
 * Klien Cloud Firestore lewat REST API v1, cukup untuk koleksi datar
 * (dokumen tanpa subkoleksi). Tanpa firebase-admin: login memakai
 * GoogleServiceAccountToken.
 *
 * Service account mengakses Firestore lewat IAM, bukan lewat security rules,
 * jadi rules boleh melarang semua penulisan dari aplikasi (firebase/firestore.rules).
 *
 * Nilai yang didukung: string, boolean, angka, Date (timestampValue), null.
 * Semua kegagalan selain "dokumen tidak ada" dilempar sebagai FirestoreError.
 */

const SCOPE = 'https://www.googleapis.com/auth/datastore';
const REQUEST_TIMEOUT_MS = 10_000;
const PAGE_SIZE = 300;

class FirestoreError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message);
    this.name = 'FirestoreError';
    this.status = status;
    this.code = code;
  }
}

/** Nilai JS -> Value Firestore. */
function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  throw new TypeError(`Nilai Firestore tidak didukung: ${typeof value}`);
}

/** Value Firestore -> nilai JS. timestampValue menjadi Date. */
function decodeValue(value) {
  if (!value || 'nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return new Date(value.timestampValue);
  // Jenis lain (map, array, referensi) tidak dipakai koleksi di sini.
  return null;
}

const encodeFields = (data) =>
  Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encodeValue(value)]));

/** Dokumen REST -> { id, ...field }. */
function decodeDocument(document) {
  const id = document.name.slice(document.name.lastIndexOf('/') + 1);
  const fields = Object.fromEntries(
    Object.entries(document.fields ?? {}).map(([key, value]) => [key, decodeValue(value)])
  );
  return { id, ...fields };
}

class FirestoreClient {
  #token;
  #fetch;
  #base;

  /**
   * @param {{
   *   projectId: string,
   *   databaseId?: string,
   *   token: { get(): Promise<string>, reset(): void },
   *   fetch?: typeof fetch
   * }} options
   */
  constructor({ projectId, databaseId = '(default)', token, fetch: fetchImpl = globalThis.fetch }) {
    if (!projectId) throw new Error('FirestoreClient butuh projectId.');
    this.#token = token;
    this.#fetch = fetchImpl;
    this.#base =
      'https://firestore.googleapis.com/v1/projects/' +
      `${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
  }

  /** Dokumen baru dengan id acak dari Firestore. */
  async create(collection, data) {
    const document = await this.#request('POST', `/${collection}`, { body: { fields: encodeFields(data) } });
    return decodeDocument(document);
  }

  /** @returns {Promise<object|null>} null bila dokumen tidak ada */
  async get(collection, id) {
    const document = await this.#request('GET', `/${collection}/${encodeURIComponent(id)}`, { notFound: null });
    return document ? decodeDocument(document) : null;
  }

  /**
   * Mengubah field yang dikirim saja (updateMask). Tidak membuat dokumen baru.
   * @returns {Promise<object|null>} null bila dokumen tidak ada
   */
  async update(collection, id, data) {
    const query = new URLSearchParams({ 'currentDocument.exists': 'true' });
    for (const key of Object.keys(data)) query.append('updateMask.fieldPaths', key);
    const document = await this.#request('PATCH', `/${collection}/${encodeURIComponent(id)}?${query}`, {
      body: { fields: encodeFields(data) },
      notFound: null,
    });
    return document ? decodeDocument(document) : null;
  }

  /** @returns {Promise<boolean>} false bila dokumen tidak ada */
  async remove(collection, id) {
    const result = await this.#request(
      'DELETE',
      `/${collection}/${encodeURIComponent(id)}?currentDocument.exists=true`,
      { notFound: false }
    );
    return result !== false;
  }

  /** Semua dokumen koleksi (berhalaman di belakang layar). */
  async list(collection) {
    const items = [];
    let pageToken = '';
    do {
      const query = new URLSearchParams({ pageSize: String(PAGE_SIZE) });
      if (pageToken) query.set('pageToken', pageToken);
      const page = await this.#request('GET', `/${collection}?${query}`);
      for (const document of page.documents ?? []) items.push(decodeDocument(document));
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return items;
  }

  async #request(method, path, { body, notFound } = {}) {
    let accessToken;
    try {
      accessToken = await this.#token.get();
    } catch (error) {
      throw new FirestoreError(error.message);
    }

    let response;
    try {
      response = await this.#fetch(this.#base + path, {
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          ...(body && { 'content-type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new FirestoreError(`jaringan: ${error.message}`);
    }

    if (response.ok) return response.json().catch(() => ({}));

    const json = await response.json().catch(() => ({}));
    const code = json?.error?.status ?? `HTTP_${response.status}`;
    const message = json?.error?.message ?? response.statusText;
    // 404 juga dipakai saat DATABASE-nya belum dibuat; itu bukan "dokumen tidak ada".
    const missingDatabase = /does not exist for project/i.test(message);
    if (response.status === 404 && notFound !== undefined && !missingDatabase) return notFound;
    if (response.status === 401) this.#token.reset();
    throw new FirestoreError(`${code}: ${message}`.slice(0, 300), {
      status: response.status,
      code,
    });
  }
}

export { FirestoreError, SCOPE as FIRESTORE_SCOPE, encodeValue, decodeValue };
export default FirestoreClient;
