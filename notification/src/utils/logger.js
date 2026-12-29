import pino from 'pino';

import env from '../config/env.js';

/**
 * Logger Pino, pola sama dengan bhap-api. Label Loki: app="bhap-notification".
 *
 * Alamat email penerima TIDAK pernah ditulis ke log (data pribadi); log cukup
 * memuat eventId, appUsersId, dan traceId. redact di bawah adalah jaring
 * pengaman kalau ada yang lupa.
 */
/** Tujuan log: stdout (JSON di produksi, pretty di dev) dan Loki bila diisi. */
function buildTargets({ isProduction, nodeEnv, log }) {
  const targets = [
    isProduction
      ? { target: 'pino/file', options: { destination: 1 }, level: log.level }
      : {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
          level: log.level,
        },
  ];

  if (log.loki) {
    targets.push({
      target: 'pino-loki',
      options: {
        host: log.loki.host,
        basicAuth: { username: log.loki.username, password: log.loki.password },
        labels: { app: 'bhap-notification', env: nodeEnv },
      },
      level: log.level,
    });
  }
  return targets;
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
  transport: { targets: buildTargets(env) },
});

export { maskForLog, buildTargets };
export default logger;
