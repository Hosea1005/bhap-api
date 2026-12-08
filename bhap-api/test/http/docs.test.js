import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import operations from '../../src/docs/operations.js';
import { dashboardPeriod } from '../../src/validators/index.js';
import { PROPERTY_STATUS } from '../../src/constants.js';

async function start(t, env) {
  const container = await buildContainer();
  const app = createApp(env ? { ...container, env: { ...container.env, ...env } } : container);
  const server = app.listen(0);
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}/api/v1`;
}

test('dokumen OpenAPI mencakup tepat semua route', async (t) => {
  const base = await start(t);
  const spec = await (await fetch(`${base}/docs/openapi.json`)).json();

  const documented = Object.entries(spec.paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((m) => `${m.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`)
  );
  assert.deepEqual(documented.sort(), Object.keys(operations).sort());
});

test('peran, input, dan unggahan diturunkan dari route', async (t) => {
  const base = await start(t);
  const { paths } = await (await fetch(`${base}/docs/openapi.json`)).json();

  const setStatus = paths['/properties/{id}/status'].patch;
  assert.equal(setStatus.description, 'Peran: ADMIN.');
  assert.deepEqual(setStatus.security, [{ bearerAuth: [] }]);
  assert.deepEqual(
    setStatus.requestBody.content['application/json'].schema.properties.status.enum,
    Object.values(PROPERTY_STATUS)
  );

  // /users/** pindah ke service auth; bhap-api tidak lagi mendokumentasikannya.
  assert.equal(Object.keys(paths).some((p) => p.startsWith('/users')), false);

  // Publik, tetapi token ADMIN boleh dikirim untuk filter status khusus.
  assert.deepEqual(paths['/properties'].get.security, [{}, { bearerAuth: [] }]);
  const query = paths['/properties'].get.parameters.map((p) => p.name);
  assert.ok(query.includes('city') && query.includes('minPrice'));

  const upload = paths['/applications/{id}/documents'].post.requestBody.content;
  const form = upload['multipart/form-data'].schema;
  assert.deepEqual(form.required, ['file', 'docType']);
  assert.match(form.properties.file.description, /application\/pdf/);
});

test('halaman Swagger UI bisa dibuka beserta asetnya', async (t) => {
  const base = await start(t);

  const page = await fetch(`${base}/docs/`);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.headers.get('content-security-policy'), /upgrade-insecure-requests/);
  assert.match(await page.text(), /swagger-ui/);

  for (const asset of ['swagger-ui-bundle.js', 'swagger-ui-init.js', 'swagger-ui.css']) {
    assert.equal((await fetch(`${base}/docs/${asset}`)).status, 200, asset);
  }
});

test('dokumentasi tidak dipasang di production', async (t) => {
  const base = await start(t, { isProduction: true });
  assert.equal((await fetch(`${base}/docs/openapi.json`)).status, 404);
});

test('periode dashboard menolak tanggal mustahil dan rentang terbalik', () => {
  const ok = (value) => dashboardPeriod.safeParse(value).success;
  assert.ok(ok({}));
  assert.ok(ok({ from: '2026-12-01', to: '2026-12-01' }));
  assert.equal(ok({ from: '2026-02-30' }), false);
  assert.equal(ok({ from: '2026-13-01' }), false);
  assert.equal(ok({ from: '2026-12-31', to: '2026-12-01' }), false);
});
