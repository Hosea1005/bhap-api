import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import CreditBureauService from '../../src/integrations/creditbureau/CreditBureauService.js';
import HttpCreditBureauService from '../../src/integrations/creditbureau/HttpCreditBureauService.js';
import MockCreditBureauService from '../../src/integrations/creditbureau/MockCreditBureauService.js';
import IdentityVerificationService from '../../src/integrations/identity/IdentityVerificationService.js';
import HttpIdentityVerificationService from '../../src/integrations/identity/HttpIdentityVerificationService.js';
import MockIdentityVerificationService from '../../src/integrations/identity/MockIdentityVerificationService.js';

afterEach(() => mock.restoreAll());

/** Jalankan adapter mock tanpa benar-benar menunggu jeda 3 detik. */
async function withoutLatency(work) {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const pending = work();
    mock.timers.tick(3000);
    return await pending;
  } finally {
    mock.timers.reset();
  }
}

function stubFetch(body) {
  return mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
}

test('kelas dasar pihak ketiga melempar "belum diimplementasikan"', async () => {
  await assert.rejects(new CreditBureauService().checkDebtor({}), /CreditBureauService\.checkDebtor/);
  await assert.rejects(new IdentityVerificationService().verifyNik({}), /IdentityVerificationService\.verifyNik/);
});

test('SLIK mock: skenario bersih dan kredit macet', async () => {
  const today = new Date().toISOString().slice(0, 10);
  assert.deepEqual(await withoutLatency(() => new MockCreditBureauService({ scenario: 'clean' }).checkDebtor()),
    { hasActiveBadDebt: false, worstCollectibility: 1, activeFacilitiesCount: 0, asOfDate: today });
  assert.deepEqual(await withoutLatency(() => new MockCreditBureauService({ scenario: 'bad_debt' }).checkDebtor()),
    { hasActiveBadDebt: true, worstCollectibility: 5, activeFacilitiesCount: 2, asOfDate: today });
});

test('e-KYC mock: cocok, tidak ditemukan, dan nama tidak cocok', async () => {
  const input = { nik: '3201', name: 'ANDI', birthDate: '1995-02-03' };
  assert.deepEqual(await withoutLatency(() => new MockIdentityVerificationService({ scenario: 'match' }).verifyNik(input)),
    { found: true, name: 'ANDI', birthDate: '1995-02-03' });
  assert.deepEqual(await withoutLatency(() => new MockIdentityVerificationService({ scenario: 'not_found' }).verifyNik(input)),
    { found: false, name: null, birthDate: null });
  assert.equal((await withoutLatency(() => new MockIdentityVerificationService({ scenario: 'mismatch' }).verifyNik(input))).birthDate, '1990-01-01');
});

test('SLIK HTTP: respons minimal memakai nilai default', async () => {
  const fetch = stubFetch({});
  const bureau = new HttpCreditBureauService({ provider: 'pefindo', baseUrl: 'https://slik.contoh', apiKey: 'k' });
  assert.equal(bureau.timeoutMs, 10_000);
  assert.deepEqual(await bureau.checkDebtor({ nik: '3201', name: 'ANDI', birthDate: '1995-02-03' }),
    { hasActiveBadDebt: false, worstCollectibility: null, activeFacilitiesCount: 0, asOfDate: null });
  assert.equal(fetch.mock.calls[0].arguments[0], 'https://slik.contoh/v1/credit-bureau/check');
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), { nik: '3201', name: 'ANDI', birth_date: '1995-02-03' });

  mock.restoreAll();
  stubFetch({ has_active_bad_debt: 1, worst_collectibility: 3, active_facilities_count: '2', as_of_date: '2026-12-01' });
  assert.deepEqual(await bureau.checkDebtor({}), { hasActiveBadDebt: true, worstCollectibility: 3, activeFacilitiesCount: 2, asOfDate: '2026-12-01' });
});

test('e-KYC HTTP: menerima found atau is_valid, birth_date atau birthDate', async () => {
  const ekyc = new HttpIdentityVerificationService({ provider: 'dukcapil', baseUrl: 'https://ekyc.contoh', apiKey: 'k', timeoutMs: 500 });
  stubFetch({});
  assert.deepEqual(await ekyc.verifyNik({ nik: '3201' }), { found: false, name: null, birthDate: null });
  mock.restoreAll();
  stubFetch({ is_valid: true, name: 'ANDI', birthDate: '1995-02-03' });
  assert.deepEqual(await ekyc.verifyNik({ nik: '3201' }), { found: true, name: 'ANDI', birthDate: '1995-02-03' });
  mock.restoreAll();
  stubFetch({ found: true, is_valid: false, birth_date: '1995-02-03' });
  assert.deepEqual(await ekyc.verifyNik({ nik: '3201' }), { found: true, name: null, birthDate: '1995-02-03' });
});

test('provider down -> error "tidak tersedia" khusus tiap layanan', async () => {
  const { CreditBureauUnavailableError, IdentityVerificationUnavailableError } = await import('../../src/errors/index.js');
  mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(new HttpCreditBureauService({ provider: 'p', baseUrl: 'https://x', apiKey: 'k' }).checkDebtor({}), CreditBureauUnavailableError);
  await assert.rejects(new HttpIdentityVerificationService({ provider: 'p', baseUrl: 'https://x', apiKey: 'k' }).verifyNik({}), IdentityVerificationUnavailableError);
});
