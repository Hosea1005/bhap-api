import { randomUUID } from 'node:crypto';

import pinoHttp from 'pino-http';

import logger from '../utils/logger.js';

/**
 * Logging per-request.
 *
 * Mengisi `req.log` -- sudah ditunggu oleh errorHandler.js
 * (`req.log?.error?.(error)`), yang sebelum ini selalu undefined sehingga
 * selalu jatuh ke console.error biasa.
 *
 * Correlation id (`req.id`) dipakai dari baris log pertama request sampai
 * baris error di errorHandler, dan dikembalikan lewat header
 * `x-request-id` -- itu yang dipakai untuk menelusuri satu request yang
 * sama lintas baris log, termasuk saat trace-nya dikirim user balik ke tim
 * ops lewat tiket.
 */
const requestLogger = pinoHttp({
  logger,

  genReqId(req, res) {
    const existing = req.headers['x-request-id'];
    const id =
      typeof existing === 'string' && existing ? existing : randomUUID();
    res.setHeader('x-request-id', id);
    return id;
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
