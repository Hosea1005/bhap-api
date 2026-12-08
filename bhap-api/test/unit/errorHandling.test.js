import '../helpers/env.js';

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import multer from 'multer';

import { errorHandler } from '../../src/middlewares/errorHandler.js';
import HttpIdentityVerificationService from '../../src/integrations/identity/HttpIdentityVerificationService.js';
import HttpCreditBureauService from '../../src/integrations/creditbureau/HttpCreditBureauService.js';
import { createApplication, searchApplications } from '../../src/validators/application.schemas.js';

async function listen(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function testApp(logged) {
  const app = express();
  app.use((req, res, next) => {
    req.log = { error: (...args) => logged.push(args) };
    next();
  });
  app.use(express.json({ limit: '1kb' }));
  const upload = multer({ limits: { fileSize: 10 } });
  app.post('/json', (req, res) => res.json({}));
  app.post('/upload', upload.single('file'), (req, res) => res.json({}));
  app.get('/boom', () => {
    throw new Error('rahasia internal');
  });
  app.use(errorHandler);
  return app;
}

const json = (body, headers = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body,
});

function form(field, content) {
  const data = new FormData();
  data.append(field, new Blob([content]), 'a.txt');
  return { method: 'POST', body: data };
}

test('kesalahan pengirim dijawab 4xx dan tidak dicatat sebagai error server', async (t) => {
  const logged = [];
  const base = await listen(t, testApp(logged));

  const cases = [
    ['/json', json('{rusak'), 400, 'VALIDATION_FAILED'],
    ['/json', json(JSON.stringify({ a: 'x'.repeat(2000) })), 413, 'PAYLOAD_TOO_LARGE'],
    ['/json', json('{}', { 'content-encoding': 'tidak-ada' }), 415, 'VALIDATION_FAILED'],
    ['/upload', form('salah', 'x'), 400, 'VALIDATION_FAILED'],
    ['/upload', form('file', 'x'.repeat(50)), 413, 'FILE_TOO_LARGE'],
    [
      '/upload',
      { method: 'POST', headers: { 'content-type': 'multipart/form-data' }, body: 'x' },
      400,
      'VALIDATION_FAILED',
    ],
    [
      '/upload',
      {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=abc' },
        body: '--abc\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\nterpotong',
      },
      400,
      'VALIDATION_FAILED',
    ],
  ];

  for (const [path, options, status, code] of cases) {
    const response = await fetch(base + path, options);
    const body = await response.json();
    assert.equal(response.status, status, `${path} -> ${code}`);
    assert.equal(body.error.code, code);
  }
  assert.equal(logged.length, 0);
});

test('error tak terduga: 500, dicatat tepat sekali, detail tidak bocor', async (t) => {
  const logged = [];
  const consoleError = t.mock.method(console, 'error', () => {});
  const base = await listen(t, testApp(logged));

  const response = await fetch(`${base}/boom`);
  const text = await response.text();

  assert.equal(response.status, 500);
  assert.doesNotMatch(text, /rahasia internal/);
  assert.equal(logged.length, 1);
  assert.equal(consoleError.mock.callCount(), 0);
});

const providers = [
  [HttpIdentityVerificationService, 'verifyNik', 'IDENTITY_VERIFICATION_UNAVAILABLE'],
  [HttpCreditBureauService, 'checkDebtor', 'CREDIT_BUREAU_UNAVAILABLE'],
];
const request = { nik: '0000000000000000', name: 'Uji', birthDate: '1990-01-01' };

for (const [Service, method, code] of providers) {
  test(`${Service.name}: provider menggantung, error, atau aneh menjadi ${code}`, async (t) => {
    const base = await listen(t, (req, res) => {
      if (req.url.startsWith('/diam')) return; // tidak pernah menjawab
      if (req.url.startsWith('/setengah')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.write('{'); // header terkirim, body tidak pernah selesai
        return;
      }
      if (req.url.startsWith('/error')) {
        res.writeHead(500).end();
        return;
      }
      res.end('bukan json');
    });

    for (const path of ['/diam', '/setengah', '/error', '/aneh']) {
      const service = new Service({ provider: 'uji', baseUrl: base + path, apiKey: 'k', timeoutMs: 200 });
      await assert.rejects(service[method](request), { code }, path);
    }
  });
}

test('tanggal yang tidak ada di kalender ditolak validator', () => {
  for (const value of ['2000-13-45', '2000-02-30', 'bukan-tanggal']) {
    assert.equal(createApplication.shape.birthDate.safeParse(value).success, false, value);
    assert.equal(searchApplications.safeParse({ from: value }).success, false, value);
  }
  assert.equal(createApplication.shape.birthDate.safeParse('2000-02-29').success, true);
});
