'use strict';

require('dotenv').config();

/**
 * Satu-satunya tempat process.env dibaca.
 *
 * Seluruh lapisan lain menerima nilai lewat parameter, bukan membaca env
 * sendiri. Itu yang membuat use case dan domain service bisa diuji tanpa
 * menyiapkan environment, dan membuat setiap konfigurasi yang dipakai aplikasi
 * terlihat di satu layar.
 */

function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(
      `Konfigurasi ${name} belum diisi. Salin .env.example menjadi .env lalu lengkapi.`
    );
  }
  return value;
}

function number(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Konfigurasi ${name} harus berupa angka, bukan "${raw}".`);
  }
  return parsed;
}

function list(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) {
  // Secret pendek membuat tanda tangan HS256 bisa ditebak dengan brute force.
  throw new Error('JWT_SECRET minimal 32 karakter.');
}

const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',

  http: Object.freeze({
    port: number('PORT', 3000),
    host: process.env.HOST || '0.0.0.0',
    corsOrigins: list('CORS_ORIGINS', ['http://localhost:5173']),
  }),

  database: Object.freeze({
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    connectString: required('DB_CONNECT_STRING'),
    poolMin: number('DB_POOL_MIN', 2),
    poolMax: number('DB_POOL_MAX', 10),
    poolIncrement: number('DB_POOL_INCREMENT', 1),
    poolTimeout: number('DB_POOL_TIMEOUT', 60),
  }),

  jwt: Object.freeze({
    secret: jwtSecret,
    accessTtl: process.env.JWT_ACCESS_TTL || '60m',
    refreshTtl: process.env.JWT_REFRESH_TTL || '30d',
    issuer: 'bhap-api',
  }),

  storage: Object.freeze({
    directory: process.env.STORAGE_DIR || './storage',
    maxUploadBytes: number('MAX_UPLOAD_BYTES', 5 * 1024 * 1024),
  }),

  business: Object.freeze({
    dsrLimitPercent: number('DSR_LIMIT_PERCENT', 35),
    scoringRuleVersion: process.env.SCORING_RULE_VERSION || 'v1.0',
    applicationNumberPrefix: process.env.APPLICATION_NUMBER_PREFIX || 'KPR',
  }),
});

module.exports = env;
