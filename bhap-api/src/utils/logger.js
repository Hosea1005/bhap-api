import pino from 'pino';

import env from '../config/env.js';
import { pinoCensor } from './maskPii.js';

/**
 * Logger terpusat berbasis Pino.
 *
 * - Development: dicetak berwarna & mudah dibaca lewat pino-pretty.
 * - Production: JSON satu baris per log ke stdout.
 * - Kalau LOKI_HOST diisi (lihat .env.example): log JUGA dikirim ke Grafana
 *   Cloud Loki lewat pino-loki, di development maupun production -- jadi
 *   bisa dites dari laptop sendiri dulu sebelum di-deploy. Tanpa LOKI_HOST,
 *   bagian ini otomatis tidak aktif; aplikasi tidak pernah gagal start
 *   gara-gara Loki tidak terisi atau tidak bisa dihubungi.
 *
 * redact WAJIB ada, bukan sekadar praktik baik: ini aplikasi KPR yang
 * memegang data pribadi (NIK, dsb) dan kredensial (password, token).
 * Menulisnya ke log melanggar UU PDP dan membuat log itu sendiri jadi
 * aset yang harus dijaga seperti database. Kalau menambah field baru ke
 * body request yang sensitif, tambahkan juga pola redaksinya di sini --
 * jangan andalkan "nanti juga keingat".
 */
const redactPaths = [
  // Header yang membawa kredensial / sesi.
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',

  // Payload login, registrasi, ganti password, refresh token.
  'req.body.password',
  'req.body.oldPassword',
  'req.body.newPassword',
  'req.body.confirmPassword',
  'req.body.token',
  'req.body.refreshToken',
  'req.body.accessToken',

  // Data pribadi nasabah (UU PDP), di body request maupun di objek yang
  // ikut di-log (mis. logger.info({ applicant }, ...)). Nilainya DI-MASK,
  // bukan dihapus: lihat utils/maskPii.js.
  ...[
    'nik', 'npwp', 'npwpNumber', 'npwpName', 'ktpName', 'placeOfBirth', 'birthDate',
    'religion', 'bloodType', 'maritalStatus', 'address', 'rtRw', 'village', 'district',
    'phone', 'email', 'monthlyIncome', 'existingInstallment', 'companyName', 'position',
  ].flatMap((field) => [`req.body.${field}`, `*.${field}`, `*.*.${field}`]),
];

/** Tujuan log pino: stdout JSON (produksi) atau pretty (dev), plus Loki bila dikonfigurasi. */
function buildTargets(config) {
  const targets = [];


  if (config.isProduction) {
    // fd 1 = stdout. JSON polos -- inilah yang nantinya diambil agent
    // Promtail/Grafana Alloy kalau log dikumpulkan dari file/container log,
    // bukan lewat pino-loki langsung.
    targets.push({
      target: 'pino/file',
      options: { destination: 1 },
      level: config.log.level,
    });
  } else {
    targets.push({
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss',
        ignore: 'pid,hostname',
      },
      level: config.log.level,
    });
  }

  if (config.log.loki) {
    targets.push({
      target: 'pino-loki',
      options: {
        host: config.log.loki.host,
        basicAuth: {
          username: config.log.loki.username,
          password: config.log.loki.password,
        },
        // Label Loki dipakai untuk filter di Grafana (mis. {app="bhap-api"}).
        // Sengaja sedikit -- banyak label unik (seperti request id) membuat
        // Loki lambat, karena tiap kombinasi label jadi "stream" terpisah.
        labels: { app: 'bhap-api', env: config.nodeEnv },
      },
      level: config.log.level,
    });
  }
  return targets;
}

const logger = pino({
  level: env.log.level,
  redact: {
    paths: redactPaths,
    // Kredensial -> [REDACTED]; data nasabah -> sebagian (3201********0001).
    censor: pinoCensor,
  },
  transport: { targets: buildTargets(env) },
});

export { buildTargets };
export default logger;
