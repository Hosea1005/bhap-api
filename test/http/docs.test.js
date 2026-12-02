'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Hanya supaya config/env lolos; test ini tidak menyentuh database.
Object.assign(process.env, {
  JWT_SECRET: 'x'.repeat(40),
  DB_USER: 'test',
  DB_PASSWORD: 'test',
  DB_CONNECT_STRING: 'test',
});

const { createApp } = require('../../src/main/app');
const { buildContainer } = require('../../src/main/container');
const operations = require('../../src/interfaces/http/docs/operations');
const { dashboardPeriod } = require('../../src/interfaces/http/validators');

async function start(t, env) {
  const container = buildContainer();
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

  const createUser = paths['/users'].post;
  assert.equal(createUser.description, 'Peran: ADMIN.');
  assert.deepEqual(createUser.security, [{ bearerAuth: [] }]);
  assert.deepEqual(
    createUser.requestBody.content['application/json'].schema.properties.role.enum,
    ['ADMIN', 'STAFF', 'NASABAH']
  );

  assert.deepEqual(paths['/properties'].get.security, []);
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
