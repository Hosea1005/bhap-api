import pino from 'pino';

import env from '../config/env.js';

/**
 * Logger Pino, pola sama dengan bhap-api. Label Loki: app="bhap-notification".
 *
 * Alamat email penerima TIDAK pernah ditulis ke log (data pribadi); log cukup
 * memuat eventId, appUsersId, dan traceId. redact di bawah adalah jaring
 * pengaman kalau ada yang lupa.
 */
const targets = [
  env.isProduction
    ? { target: 'pino/file', options: { destination: 1 }, level: env.log.level }
    : {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
        level: env.log.level,
      },
];

if (env.log.loki) {
  targets.push({
    target: 'pino-loki',
    options: {
      host: env.log.loki.host,
      basicAuth: { username: env.log.loki.username, password: env.log.loki.password },
      labels: { app: 'bhap-notification', env: env.nodeEnv },
    },
    level: env.log.level,
  });
}

/** Censor Pino: (value, path[]) -> nilai pengganti. */
function maskForLog(value, path) {
  if (value === null || value === undefined) return value;
  const key = String(path?.[path.length - 1] ?? '').toLowerCase();
  if (key === 'password' || typeof value !== 'string') return '[REDACTED]';
  if (key === 'email' || key === 'to') {
    const at = value.indexOf('@');
    return at > 0 ? `${value[0]}***${value.slice(at)}` : '[REDACTED]';
  }
  if (key === 'name') {
    return value.split(/\s+/).filter(Boolean).map((word) => `${word[0]}***`).join(' ');
  }
  return '[REDACTED]';
}

const logger = pino({
  level: env.log.level,
  redact: {
    paths: [
      'email', 'to', '*.email', '*.to', 'data.applicant.email', 'data.email',
      // Bukan '*.name': itu ikut menyamarkan err.name di log error.
      'data.applicant.name', 'data.name', 'applicant.name',
      'password', '*.password',
    ],
    // Data nasabah di-mask sebagian supaya log tetap bisa dipakai menelusuri
    // ("b***@example.com"), kredensial dihapus utuh.
    censor: maskForLog,
  },
  transport: { targets },
});

export default logger;
