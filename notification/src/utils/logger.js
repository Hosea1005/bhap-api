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

const logger = pino({
  level: env.log.level,
  redact: {
    paths: ['email', 'to', '*.email', '*.to', 'data.applicant.email', 'data.email', 'password', '*.password'],
    censor: '[REDACTED]',
  },
  transport: { targets },
});

export default logger;
