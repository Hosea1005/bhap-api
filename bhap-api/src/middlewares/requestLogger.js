import { randomUUID } from 'node:crypto';

import pinoHttp from 'pino-http';

import logger from '../utils/logger.js';

/**
 * Logging per-request + traceId.
 *
 * Mengisi `req.log` -- sudah ditunggu oleh errorHandler.js
 * (`req.log?.error?.(error)`).
 *
 * traceId (`req.id`):
 * - Diambil dari header `x-trace-id` (atau `x-request-id`, nama lama) kalau
 *   klien mengirimnya -- jadi frontend bisa memakai SATU traceId untuk
 *   request ke bhap-api dan auth (Java) sekaligus. Kalau tidak ada, dibuat
 *   UUID baru.
 * - Dikembalikan lewat header `x-trace-id` (di-expose lewat CORS di app.js
 *   supaya bisa dibaca frontend, mis. untuk ditampilkan di pesan error).
 * - Ikut di SETIAP baris log `req.log` sebagai field `traceId`
 *   (customProps), termasuk baris error di errorHandler.
 *
 * Cari di Grafana: {app="bhap-api"} |= "<traceId>"
 *   atau          {app="bhap-api"} | json | traceId="<traceId>"
 */
// Hanya terima traceId dari klien yang "wajar" -- cegah log injection.
const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

const requestLogger = pinoHttp({
  logger,

  genReqId(req, res) {
    const incoming = [req.headers['x-trace-id'], req.headers['x-request-id']].find(
      (value) => typeof value === 'string' && SAFE_ID.test(value)
    );
    const traceId = incoming ?? randomUUID();
    res.setHeader('x-trace-id', traceId);
    return traceId;
  },

  customProps(req) {
    return { traceId: req.id };
  },

  customLogLevel(req, res, error) {
    if (error || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },

  customSuccessMessage(req, res) {
    return `${req.method} ${req.originalUrl || req.url} ${res.statusCode}`;
  },

  customErrorMessage(req, res, error) {
    return `${req.method} ${req.originalUrl || req.url} ${res.statusCode} - ${error.message}`;
  },

  // Body/headers login dkk sudah aman lewat redact di logger.js -- ini
  // cuma supaya atribut bawaan pino-http (req.headers, req.remoteAddress,
  // dst) tidak membengkakkan setiap baris log.
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url,
      };
    },
    res(res) {
      return {
        statusCode: res.statusCode,
      };
    },
  },
});

export default requestLogger;
