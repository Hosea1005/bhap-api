import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';

// Garis miring di akhir dan spasi sengaja ada: harus tetap cocok dengan header
// Origin dari browser. Di-set sebelum config/env dimuat (import dinamis).
process.env.CORS_ORIGINS = 'https://web.example.com/, http://localhost:5173';
const { createApp } = await import('../../src/app.js');
const { buildContainer } = await import('../../src/container.js');

async function start(t) {
  const app = createApp(await buildContainer());
  const server = app.listen(0);
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}/api/v1`;
}

function preflight(base, origin) {
  return fetch(`${base}/applications`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization',
    },
  });
}

test('origin yang terdaftar dengan "/" di akhir tetap diizinkan, termasuk preflight', async (t) => {
  const base = await start(t);

  const res = await preflight(base, 'https://web.example.com');
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://web.example.com');
  assert.equal(res.headers.get('access-control-allow-credentials'), 'true');

  const local = await preflight(base, 'http://localhost:5173');
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:5173');
});

test('origin lain tidak mendapat header CORS', async (t) => {
  const base = await start(t);

  const res = await preflight(base, 'https://evil.example.com');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('request tanpa Origin (mobile, curl) tetap dilayani', async (t) => {
  const base = await start(t);

  const res = await fetch(`${base}/tidak-ada`);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('response biasa membawa x-trace-id yang bisa dibaca frontend', async (t) => {
  const base = await start(t);

  const res = await fetch(`${base}/tidak-ada`, { headers: { Origin: 'https://web.example.com' } });
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://web.example.com');
  assert.equal(res.headers.get('access-control-expose-headers'), 'x-trace-id');
});
