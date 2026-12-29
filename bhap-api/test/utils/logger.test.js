import test from 'node:test';
import assert from 'node:assert/strict';

import logger, { buildTargets } from '../../src/utils/logger.js';

test('produksi: JSON ke stdout; dev: pino-pretty', () => {
  const prod = buildTargets({ isProduction: true, nodeEnv: 'production', log: { level: 'info', loki: null } });
  assert.deepEqual(prod, [{ target: 'pino/file', options: { destination: 1 }, level: 'info' }]);
  const dev = buildTargets({ isProduction: false, nodeEnv: 'development', log: { level: 'debug', loki: null } });
  assert.equal(dev.length, 1);
  assert.equal(dev[0].target, 'pino-pretty');
  assert.equal(dev[0].level, 'debug');
});

test('Loki ditambahkan dengan basic auth dan label sedikit', () => {
  const targets = buildTargets({ isProduction: true, nodeEnv: 'production', log: { level: 'warn', loki: { host: 'https://loki', username: 'u', password: 'p' } } });
  assert.equal(targets.length, 2);
  assert.deepEqual(targets[1], {
    target: 'pino-loki',
    options: { host: 'https://loki', basicAuth: { username: 'u', password: 'p' }, labels: { app: 'bhap-api', env: 'production' } },
    level: 'warn',
  });
});

test('logger aplikasi memakai level konfigurasi test', () => {
  assert.equal(logger.level, 'fatal');
});
