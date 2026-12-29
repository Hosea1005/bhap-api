import './helpers/env.js';

import test from 'node:test';
import assert from 'node:assert/strict';

const { default: logger, maskForLog } = await import('../src/utils/logger.js');

test('logger: level dari LOG_LEVEL', () => {
  assert.equal(logger.level, 'fatal');
});

test('maskForLog: email dan alamat tujuan di-mask sebagian', () => {
  assert.equal(maskForLog('andi@example.com', ['data', 'applicant', 'email']), 'a***@example.com');
  assert.equal(maskForLog('budi@bank.co.id', ['to']), 'b***@bank.co.id');
  assert.equal(maskForLog('bukan-email', ['email']), '[REDACTED]');
  assert.equal(maskForLog('@awal', ['email']), '[REDACTED]');
});

test('maskForLog: nama disingkat per kata', () => {
  assert.equal(maskForLog('Andi  Pratama', ['data', 'name']), 'A*** P***');
});

test('maskForLog: kata sandi, bukan string, dan kunci lain dihapus utuh', () => {
  assert.equal(maskForLog('rahasia', ['password']), '[REDACTED]');
  assert.equal(maskForLog('rahasia', ['PASSWORD']), '[REDACTED]');
  assert.equal(maskForLog(12345, ['email']), '[REDACTED]');
  assert.equal(maskForLog('x', ['token']), '[REDACTED]');
  assert.equal(maskForLog('x', undefined), '[REDACTED]');
});

test('maskForLog: null/undefined dibiarkan', () => {
  assert.equal(maskForLog(null, ['email']), null);
  assert.equal(maskForLog(undefined, ['email']), undefined);
});

const { buildTargets } = await import('../src/utils/logger.js');

test('buildTargets: dev memakai pino-pretty, tanpa Loki', () => {
  const targets = buildTargets({ isProduction: false, nodeEnv: 'development', log: { level: 'debug', loki: null } });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].target, 'pino-pretty');
  assert.equal(targets[0].level, 'debug');
});

test('buildTargets: produksi JSON ke stdout, plus Loki dengan label app', () => {
  const targets = buildTargets({
    isProduction: true,
    nodeEnv: 'production',
    log: { level: 'info', loki: { host: 'https://loki.test', username: 'id', password: 'tok' } },
  });
  assert.deepEqual(targets[0], { target: 'pino/file', options: { destination: 1 }, level: 'info' });
  assert.deepEqual(targets[1], {
    target: 'pino-loki',
    options: {
      host: 'https://loki.test',
      basicAuth: { username: 'id', password: 'tok' },
      labels: { app: 'bhap-notification', env: 'production' },
    },
    level: 'info',
  });
});
