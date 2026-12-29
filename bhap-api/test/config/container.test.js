import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import env from '../../src/config/env.js';
import { buildContainer, readServiceAccount, createFirestore } from '../../src/container.js';
import logger from '../../src/utils/logger.js';
import LocalFileStorage from '../../src/integrations/storage/LocalFileStorage.js';
import SupabaseFileStorage from '../../src/integrations/storage/SupabaseFileStorage.js';
import RabbitMqEventPublisher from '../../src/integrations/messaging/RabbitMqEventPublisher.js';
import OutboxRelayService from '../../src/services/outboxRelayService.js';
import FirestoreClient from '../../src/integrations/firebase/FirestoreClient.js';

/** Konfigurasi turunan dari env test (semua layanan luar mati), ditimpa per bagian. */
function config(overrides = {}) {
  const merged = { ...env };
  for (const [key, value] of Object.entries(overrides)) merged[key] = { ...env[key], ...value };
  return merged;
}

function withTempDir(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhap-container-'));
  try {
    return work(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function fakeServiceAccount(dir, extra = {}) {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const file = path.join(dir, 'sa.json');
  fs.writeFileSync(file, JSON.stringify({
    type: 'service_account', project_id: 'proyek-palsu', client_email: 'sa@proyek-palsu.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), ...extra,
  }));
  return file;
}

test('default test: storage lokal, tanpa AI/e-KYC/SLIK/Firebase/RabbitMQ', async () => {
  const container = await buildContainer();
  assert.equal(container.env, env);
  assert.ok(container.integrations.fileStorage instanceof LocalFileStorage);
  assert.deepEqual(container.background, { eventPublisher: null, outboxRelay: null });
  assert.equal(typeof container.services.healthService.version, 'string');
  assert.equal(container.services.healthService.version === 'unknown', false, 'versi dibaca dari package.json');
  assert.ok(container.repositories.users);
});

test('provider dipilih dari konfigurasi: Supabase, Gemini, mock e-KYC/SLIK, RabbitMQ', async () => {
  const container = await buildContainer(config({
    storage: { provider: 'supabase', supabase: { url: 'http://localhost:1', serviceRoleKey: 'kunci-palsu', bucket: 'b' } },
    ai: { geminiApiKey: 'kunci-palsu' },
    ekyc: { provider: 'mock', mockScenario: 'mismatch' },
    slikOjk: { provider: 'mock', mockScenario: 'bad_debt' },
    messaging: { rabbitmqUrl: 'amqp://localhost:1', relayIntervalMs: 500 },
  }));
  assert.ok(container.integrations.fileStorage instanceof SupabaseFileStorage);
  assert.ok(container.services.documentService.documentExtractionService);
  assert.ok(container.services.scoringService.creditInsightService);
  assert.equal((await buildContainer()).services.scoringService.creditInsightService, null);
  assert.equal(container.services.complianceService.identityVerificationService.scenario, 'mismatch');
  assert.equal(container.services.complianceService.creditBureauService.scenario, 'bad_debt');
  assert.ok(container.background.eventPublisher instanceof RabbitMqEventPublisher);
  assert.ok(container.background.outboxRelay instanceof OutboxRelayService);
  assert.equal(container.background.outboxRelay.intervalMs, 500);
  assert.equal(container.background.eventPublisher.isConnected(), false, 'tidak menyambung saat dirakit');
});

test('e-KYC/SLIK HTTP dipakai bila ada API key', async () => {
  const container = await buildContainer(config({
    ekyc: { provider: 'dukcapil', apiKey: 'k', baseUrl: 'https://ekyc.contoh' },
    slikOjk: { provider: 'pefindo', apiKey: 'k', baseUrl: 'https://slik.contoh' },
  }));
  assert.equal(container.services.complianceService.identityVerificationService.baseUrl, 'https://ekyc.contoh');
  assert.equal(container.services.complianceService.creditBureauService.baseUrl, 'https://slik.contoh');
});

test('Firebase: service account valid mengaktifkan Firestore dan penanda token', async () => {
  await withTempDir(async (dir) => {
    const file = fakeServiceAccount(dir);
    const container = await buildContainer(config({ firebase: { serviceAccountFile: file, projectId: null } }));
    assert.equal(container.services.announcementService.announcements.isConfigured, true);
    assert.equal((await buildContainer()).services.announcementService.announcements.isConfigured, false);
  });
});

test('readServiceAccount: kosong, tidak ada, bukan service account, field kurang', () => {
  const log = mock.method(logger, 'error', () => {});
  try {
    assert.equal(readServiceAccount(null), null);
    withTempDir((dir) => {
      assert.equal(readServiceAccount(path.join(dir, 'tidak-ada.json')), null);
      assert.equal(log.mock.calls.at(-1).arguments[0].reason, 'ENOENT');

      const wrongType = path.join(dir, 'a.json');
      fs.writeFileSync(wrongType, JSON.stringify({ type: 'authorized_user' }));
      assert.equal(readServiceAccount(wrongType), null);
      assert.equal(log.mock.calls.at(-1).arguments[0].reason, 'bukan service account');

      const incomplete = path.join(dir, 'b.json');
      fs.writeFileSync(incomplete, JSON.stringify({ type: 'service_account', client_email: 'x' }));
      assert.equal(readServiceAccount(incomplete), null);
      assert.equal(log.mock.calls.at(-1).arguments[0].reason, 'client_email/private_key kosong');

      const valid = fakeServiceAccount(dir);
      assert.equal(readServiceAccount(valid).project_id, 'proyek-palsu');
    });
    assert.equal(log.mock.callCount(), 3);
  } finally {
    mock.restoreAll();
  }
});

test('createFirestore: tanpa akun -> null; projectId konfigurasi menang atas project_id akun', () => {
  assert.equal(createFirestore(null, {}), null);
  withTempDir((dir) => {
    const account = JSON.parse(fs.readFileSync(fakeServiceAccount(dir), 'utf8'));
    assert.ok(createFirestore(account, { projectId: null, firestoreDatabaseId: '(default)' }) instanceof FirestoreClient);
    assert.ok(createFirestore(account, { projectId: 'lain', firestoreDatabaseId: 'db2' }) instanceof FirestoreClient);
  });
});
