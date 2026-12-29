import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateIdentity } from '../../src/rules/identityCheck.js';
import { rejectionSuggestions } from '../../src/rules/rejectionSuggestions.js';
import { evaluateExtraction } from '../../src/rules/documentMatch.js';

const severityOf = (result, field) => result.findings.find((f) => f.field === field)?.severity;

test('cek Dukcapil: nama/tanggal lahir berbeda = high; vendor tanpa pembanding = low', () => {
  const application = { birthDate: '1990-01-01' };
  const applicant = { name: 'Andi Saputra' };

  const mismatch = evaluateIdentity({ dukcapil: { found: true, name: 'BUDI', birthDate: '1991-02-02' }, application, applicant });
  assert.equal(severityOf(mismatch, 'name'), 'high');
  assert.match(mismatch.findings.find((f) => f.field === 'name').message, /\("BUDI"\) berbeda dari nama akun nasabah \("Andi Saputra"\)/);
  assert.equal(severityOf(mismatch, 'birthDate'), 'high');

  const sparse = evaluateIdentity({ dukcapil: { found: true }, application, applicant });
  assert.equal(severityOf(sparse, 'name'), 'low');
  assert.equal(severityOf(sparse, 'birthDate'), 'low');

  const match = evaluateIdentity({ dukcapil: { found: true, name: ' andi  saputra ', birthDate: '1990-01-01' }, application, applicant });
  assert.equal(severityOf(match, 'name'), 'info');
  assert.equal(severityOf(match, 'birthDate'), 'info');

  const loose = evaluateIdentity({ dukcapil: { found: true, name: 'X', birthDate: 'Y' } });
  assert.equal(severityOf(loose, 'name'), 'high', 'tanpa data pembanding dari pengajuan');
});

const rejected = {
  propertyPriceSnapshot: 1_000_000_000, dpPercentage: 10, tenorMonths: 240, interestRateSnapshot: 7.5,
  monthlyIncome: 20_000_000, existingInstallment: 0,
};

test('saran penolakan: naikkan DP, turunkan harga, dan saran umum', () => {
  assert.deepEqual(rejectionSuggestions({ application: rejected, dsrLimitPercent: 35, dpMaxPercent: 90 }), [
    'Naikkan DP ke 15% → cicilan ± Rp6.847.542/bln',
    'Pilih rumah ≤ Rp965.000.000 dengan DP 10%',
    'Cantumkan semua cicilan berjalan dengan benar dan lampirkan dokumen yang jelas',
  ]);

  // DP yang dibutuhkan (50%) melebihi batas maksimum 40% -> saran DP tidak muncul.
  const capped = rejectionSuggestions({ application: { ...rejected, monthlyIncome: 12_000_000 }, dsrLimitPercent: 35, dpMaxPercent: 40 });
  assert.deepEqual(capped.map((t) => t.split(' ')[0]), ['Pilih', 'Cantumkan']);

  // Cicilan lain sudah menghabiskan batas DSR: tidak ada plafon -> hanya saran umum.
  const noRoom = rejectionSuggestions({ application: { ...rejected, existingInstallment: 10_000_000 }, dsrLimitPercent: 35, dpMaxPercent: 90 });
  assert.equal(noRoom.length, 1);
  assert.match(noRoom[0], /^Cantumkan semua cicilan/);
});

test('slip gaji: gaji tidak terbaca, klaim pengajuan tidak valid, bruto < bersih', () => {
  const run = (fields, application = { monthlyIncome: 10_000_000 }) =>
    evaluateExtraction({ docType: 'SLIP_GAJI', fields: { isLikelyPayslip: true, ...fields }, application, applicant: {}, confidence: 'high' });

  assert.equal(severityOf(run({ monthlyIncome: null }), 'monthlyIncome'), 'medium');
  assert.equal(severityOf(run({ monthlyIncome: 'abc' }), 'monthlyIncome'), 'medium');
  assert.equal(severityOf(run({ monthlyIncome: 10_000_000 }, { monthlyIncome: 0 }), 'monthlyIncome'), 'low');
  const swapped = run({ grossIncome: 8_000_000, monthlyIncome: 10_000_000 });
  assert.equal(severityOf(swapped, 'grossIncome'), 'low');
});
