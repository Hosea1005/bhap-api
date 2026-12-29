import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createEnv } from '../../src/config/env.js';

/** Konfigurasi minimal yang valid; nilai palsu, tidak menyentuh layanan nyata. */
const BASE = Object.freeze({
  DB_USER: 'u', DB_PASSWORD: 'p', DB_CONNECT_STRING: 'localhost/XE',
  JWT_PUBLIC_KEY: 'kunci-publik-palsu', FIELD_ENCRYPTION_KEY: 'kunci-palsu',
});
const make = (extra = {}) => createEnv({ ...BASE, ...extra });

test('default saat hanya variabel wajib yang diisi', () => {
  const env = make();
  assert.equal(env.nodeEnv, 'development');
  assert.equal(env.isProduction, false);
  assert.deepEqual(env.http, { port: 3000, host: '0.0.0.0', corsOrigins: ['http://localhost:5173'] });
  assert.equal(env.database.poolMax, 10);
  assert.deepEqual(env.jwt, { publicKey: 'kunci-publik-palsu', issuer: 'bhap-auth', audience: 'bhap-business' });
  assert.equal(env.storage.provider, 'local');
  assert.equal(env.storage.supabase, null);
  assert.equal(env.business.requireApplicationConfirmation, false);
  assert.equal(env.ai.geminiApiKey, null);
  assert.equal(env.ai.checkUploadContent, true);
  assert.equal(env.ekyc.mockScenario, 'match');
  assert.equal(env.slikOjk.mockScenario, 'clean');
  assert.equal(env.firebase.uidPrefix, null);
  assert.equal(env.firebase.firestoreDatabaseId, '(default)');
  assert.equal(env.messaging.exchange, 'bhap.events');
  assert.equal(env.log.level, 'debug');
  assert.equal(env.log.loki, null);
  assert.ok(Object.isFrozen(env) && Object.isFrozen(env.http));
});

test('nilai terisi: angka, daftar CORS (tanpa slash akhir), boolean, pilihan, Supabase, Loki', () => {
  const env = make({
    NODE_ENV: 'production', PORT: '8080', HOST: '127.0.0.1', CORS_ORIGINS: 'https://a.id/, https://b.id//, ,',
    STORAGE_PROVIDER: 'supabase', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srk',
    REQUIRE_APPLICATION_CONFIRMATION: ' YES ', DOCUMENT_CONTENT_CHECK: '0', EKYC_MOCK_SCENARIO: 'not_found',
    SLIK_OJK_MOCK_SCENARIO: 'bad_debt', FIREBASE_UID_PREFIX: 'bhap-dev', LOKI_HOST: 'https://loki', LOKI_USERNAME: 'l', LOKI_PASSWORD: 'p',
    JWT_PUBLIC_KEY: 'baris1\\nbaris2', GEMINI_API_KEY: 'g',
  });
  assert.equal(env.isProduction, true);
  assert.equal(env.log.level, 'info');
  assert.equal(env.http.port, 8080);
  assert.deepEqual(env.http.corsOrigins, ['https://a.id', 'https://b.id']);
  assert.deepEqual(env.storage.supabase, { url: 'https://x.supabase.co', serviceRoleKey: 'srk', bucket: 'documents' });
  assert.equal(env.business.requireApplicationConfirmation, true);
  assert.equal(env.ai.checkUploadContent, false);
  assert.equal(env.ekyc.mockScenario, 'not_found');
  assert.equal(env.slikOjk.mockScenario, 'bad_debt');
  assert.equal(env.firebase.uidPrefix, 'bhap-dev');
  assert.deepEqual(env.log.loki, { host: 'https://loki', username: 'l', password: 'p' });
  assert.equal(env.jwt.publicKey, 'baris1\nbaris2', '\\n dari .env jadi baris baru');
  assert.equal(make({ REQUIRE_APPLICATION_CONFIRMATION: 'false' }).business.requireApplicationConfirmation, false);
});

test('variabel wajib kosong ditolak dengan pesan yang menyebut namanya', () => {
  for (const name of ['DB_USER', 'DB_PASSWORD', 'DB_CONNECT_STRING', 'FIELD_ENCRYPTION_KEY']) {
    assert.throws(() => make({ [name]: '' }), new RegExp(`Konfigurasi ${name} belum diisi`));
  }
  assert.throws(() => make({ STORAGE_PROVIDER: 'supabase' }), /SUPABASE_URL belum diisi/);
  assert.throws(() => make({ LOKI_HOST: 'https://loki' }), /LOKI_USERNAME belum diisi/);
});

test('format salah ditolak: angka, boolean, pilihan, prefix UID Firebase', () => {
  assert.throws(() => make({ PORT: 'delapan' }), /PORT harus berupa angka, bukan "delapan"/);
  assert.throws(() => make({ DOCUMENT_CONTENT_CHECK: 'mungkin' }), /harus true atau false/);
  assert.throws(() => make({ LOG_LEVEL: 'verbose' }), /LOG_LEVEL harus salah satu dari \[fatal, error/);
  assert.throws(() => make({ FIREBASE_UID_PREFIX: 'BHAP_Dev' }), /FIREBASE_UID_PREFIX hanya boleh huruf kecil/);
  assert.equal(make({ LOG_LEVEL: 'warn' }).log.level, 'warn');
});

test('kunci publik JWT: dari berkas, berkas tidak terbaca, atau tidak diisi sama sekali', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhap-env-'));
  try {
    const file = path.join(dir, 'public.pem');
    fs.writeFileSync(file, '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----\n');
    assert.match(make({ JWT_PUBLIC_KEY: '', JWT_PUBLIC_KEY_PATH: file }).jwt.publicKey, /BEGIN PUBLIC KEY/);
    assert.throws(() => make({ JWT_PUBLIC_KEY: '', JWT_PUBLIC_KEY_PATH: path.join(dir, 'tidak-ada.pem') }), /tidak bisa dibaca/);
    assert.throws(() => make({ JWT_PUBLIC_KEY: '' }), /JWT_PUBLIC_KEY atau JWT_PUBLIC_KEY_PATH belum diisi/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('default membaca process.env', () => {
  assert.equal(createEnv().database.user, process.env.DB_USER);
});
