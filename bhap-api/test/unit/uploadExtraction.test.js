import test from 'node:test';
import assert from 'node:assert/strict';

import { toUploadExtraction, EXTRACTABLE_DOCUMENT_TYPES } from '../../src/rules/uploadExtraction.js';

test('jenis yang bisa diekstrak: KTP, NPWP, SLIP_GAJI', () => {
  assert.deepEqual([...EXTRACTABLE_DOCUMENT_TYPES], ['KTP', 'NPWP', 'SLIP_GAJI']);
});

test('KTP: field dikenal diteruskan, field karangan dibuang, kosong jadi null', () => {
  const r = toUploadExtraction({
    docType: 'KTP',
    extraction: { fields: { nik: '3171234567890001', name: 'Budi', address: '', hobi: 'x' }, confidence: 'high', warnings: [] },
  });
  assert.equal(r.readable, true);
  assert.equal(r.fileStored, false);
  assert.equal(r.fields.nik, '3171234567890001');
  assert.equal(r.fields.address, null);
  assert.equal(r.fields.birthDate, null);
  assert.equal('hobi' in r.fields, false);
  assert.equal(Object.keys(r.fields).length, 15);
});

test('tidak ada yang terbaca -> readable false', () => {
  const r = toUploadExtraction({ docType: 'NPWP', extraction: { fields: {}, confidence: 'low', warnings: ['buram'] } });
  assert.equal(r.readable, false);
  assert.deepEqual(r.fields, { npwp: null, name: null });
  assert.deepEqual(r.warnings, ['buram']);
});

test('slip gaji yang ternyata bukan slip gaji -> readable false walau ada nama', () => {
  const r = toUploadExtraction({
    docType: 'SLIP_GAJI',
    extraction: { fields: { isLikelyPayslip: false, name: 'Budi' }, confidence: 'medium' },
  });
  assert.equal(r.readable, false);
  assert.equal(r.fields.isLikelyPayslip, false);
  assert.deepEqual(r.warnings, []);
});
