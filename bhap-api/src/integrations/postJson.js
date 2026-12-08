import logger from '../utils/logger.js';

/**
 * POST JSON ke provider luar, dengan batas waktu.
 *
 * fetch() bawaan bisa menunggu bermenit-menit; provider yang lambat akan
 * menahan request staf dan koneksi server. Semua kegagalan (timeout, jaringan,
 * HTTP error, body bukan JSON) menjadi satu error 503 buatan pemanggil.
 *
 * Detailnya hanya masuk log, tanpa isi request/respons (berisi NIK).
 */
async function postJson({ url, apiKey, body, timeoutMs, provider, unavailable }) {
  let status;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      // Berlaku sampai body respons selesai dibaca, bukan hanya sampai header.
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    if (response.ok) return await response.json();
    logger.warn({ provider, status }, 'provider luar menjawab error');
  } catch (error) {
    const reason =
      error.name === 'TimeoutError' ? `timeout ${timeoutMs} ms` : (error.cause?.code ?? error.name);
    logger.warn({ provider, status, reason }, 'panggilan ke provider luar gagal');
  }
  throw unavailable();
}

export default postJson;
