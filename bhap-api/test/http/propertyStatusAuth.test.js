import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import { UnauthorizedError } from '../../src/errors/index.js';

/**
 * GET /properties: autentikasi opsional. Token hanya diperiksa bila header
 * dikirim DAN filter status khusus ADMIN diminta; tanpa token, service yang
 * membuang filter itu (lihat test/unit/access.test.js).
 */
test('GET /properties: token hanya diverifikasi untuk filter status khusus ADMIN', async (t) => {
  const container = await buildContainer();
  container.integrations.tokenService.verifyAccessToken = () => { throw new UnauthorizedError('TOKEN_INVALID', 'Sesi kamu berakhir.'); };
  const seen = [];
  container.services.propertyService.searchProperties = async ({ actor, status }) => {
    seen.push({ actor: actor?.role ?? null, status: status ?? null });
    return { items: [], total: 0 };
  };
  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const get = async (path, headers = {}) => {
    const response = await fetch(base + path, { headers });
    await response.arrayBuffer();
    return response.status;
  };

  assert.equal(await get('/properties?status=INACTIVE'), 200, 'anonim: lolos, filter dibuang service');
  assert.equal(await get('/properties?status=INACTIVE', { authorization: 'Bearer rusak' }), 401, 'token dikirim untuk filter ADMIN: diverifikasi');
  assert.equal(await get('/properties?status=AVAILABLE', { authorization: 'Bearer rusak' }), 200, 'filter biasa: token diabaikan');
  assert.deepEqual(seen.map((s) => s.actor), [null, null]);
});
