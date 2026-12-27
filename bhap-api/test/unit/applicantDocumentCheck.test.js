import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import DocumentService from '../../src/services/documentService.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';
import { toApplicantDocumentCheck } from '../../src/rules/applicantDocumentCheck.js';
import { evaluateExtraction } from '../../src/rules/documentMatch.js';

const owner = new User({ appUsersId: 7, role: 'NASABAH' });
const stranger = new User({ appUsersId: 99, role: 'NASABAH' });
const staff = new User({ appUsersId: 2, role: 'STAFF', branchesId: 1 });

function service({ status = 'SUBMITTED', docType = 'KTP', fields, confidence = 'high', saved = [] } = {}) {
  return new DocumentService({
    applications: {
      findById: async () =>
        new Application({
          applicationsId: 1, appUsersId: 7, propertiesId: 3, branchesId: 1, status,
          monthlyIncome: 20_000_000, birthDate: '1992-01-01', employmentStatus: 'KARYAWAN_TETAP',
        }),
    },
    documents: { findById: async () => ({ documentsId: 5, applicationsId: 1, docType, fileUrl: 'x.png', mimeType: 'image/png' }) },
    users: { findById: async () => ({ appUsersId: 7, name: 'Andi Wijaya' }) },
    identities: { save: async (...args) => saved.push(args) },
    fileStorage: { readStream: async () => Readable.from([Buffer.from('bytes')]) },
    documentExtractionService: {
      extract: async () => ({
        fields: fields ?? { nik: '3171234567890001', name: 'Andi Wijaya', birthDate: '1992-01-01' },
        confidence,
        warnings: ['model warning in English'],
      }),
    },
  });
}

test('nasabah pemilik: ringkasan tanpa NIK, tanpa suggestion staf, tanpa menulis profil', async () => {
  const saved = [];
  const result = await service({ saved }).assistDocumentVerification({ actor: owner, applicationsId: 1, documentsId: 5 });
  assert.equal(result.result, 'CLEAR');
  assert.equal(result.suggestion, undefined);
  assert.equal(result.extractedFields, undefined);
  assert.equal(result.savedToProfile, undefined);
  assert.equal(result.nextStep, null);
  assert.doesNotMatch(JSON.stringify(result), /3171234567890001|English/);
  assert.deepEqual(result.checks.map((c) => c.status), ['OK', 'OK', 'OK']);
  assert.deepEqual(saved, []);
});

test('staf tetap menerima respons lengkap dan profil tetap disimpan', async () => {
  const saved = [];
  const result = await service({ saved }).assistDocumentVerification({ actor: staff, applicationsId: 1, documentsId: 5 });
  assert.equal(result.suggestion, 'MATCH');
  assert.equal(result.extractedFields.nik, '3171234567890001');
  assert.equal(result.savedToProfile, true);
  assert.equal(saved.length, 1);
});

test('nasabah lain -> 404', async () => {
  await assert.rejects(
    service().assistDocumentVerification({ actor: stranger, applicationsId: 1, documentsId: 5 }),
    { code: 'NOT_FOUND' }
  );
});

test('nasabah: hanya selama masih bisa unggah ulang, dan hanya jenis yang didukung AI', async () => {
  await assert.rejects(
    service({ status: 'UNDER_REVIEW' }).assistDocumentVerification({ actor: owner, applicationsId: 1, documentsId: 5 }),
    { code: 'BUSINESS_RULE_VIOLATED' }
  );
  await assert.rejects(
    service({ docType: 'REKENING_KORAN' }).assistDocumentVerification({ actor: owner, applicationsId: 1, documentsId: 5 }),
    (error) => error.code === 'BUSINESS_RULE_VIOLATED' && error.details.docType === 'REKENING_KORAN'
  );
  // Staf tidak dibatasi status.
  const result = await service({ status: 'UNDER_REVIEW' }).assistDocumentVerification({ actor: staff, applicationsId: 1, documentsId: 5 });
  assert.equal(result.suggestion, 'MATCH');
});

test('slip gaji berbeda: nasabah tidak melihat angka gaji maupun persen selisih', async () => {
  const result = await service({ docType: 'SLIP_GAJI', fields: { isLikelyPayslip: true, monthlyIncome: 12_000_000 } })
    .assistDocumentVerification({ actor: owner, applicationsId: 1, documentsId: 5 });
  assert.equal(result.result, 'NEEDS_ATTENTION');
  const income = result.checks.find((c) => c.field === 'monthlyIncome');
  assert.equal(income.status, 'MISMATCH');
  assert.doesNotMatch(JSON.stringify(result), /12\.000\.000|20\.000\.000|%/);
  // Beda isi form bukan soal kualitas berkas: tidak disarankan unggah ulang.
  assert.equal(result.nextStep, null);
});

test('berkas buram / salah jenis: disarankan unggah ulang', () => {
  const blurry = evaluateExtraction({ docType: 'KTP', fields: {}, application: { birthDate: '1992-01-01' }, applicant: { name: 'A' }, confidence: 'low' });
  const check = toApplicantDocumentCheck({
    document: { documentsId: 5, docType: 'KTP' }, ...blurry, confidence: 'low', canReupload: true,
  });
  assert.equal(check.result, 'NEEDS_ATTENTION');
  assert.ok(check.checks.some((c) => c.status === 'UNREADABLE'));
  assert.ok(check.checks.some((c) => c.status === 'UNCLEAR'));
  assert.match(check.nextStep, /unggah ulang/);

  const wrong = evaluateExtraction({ docType: 'SLIP_GAJI', fields: { isLikelyPayslip: false }, application: { monthlyIncome: 1 } });
  const wrongCheck = toApplicantDocumentCheck({ document: { documentsId: 6, docType: 'SLIP_GAJI' }, ...wrong, confidence: 'high', canReupload: true });
  assert.equal(wrongCheck.checks[0].status, 'WRONG_DOCUMENT');
  assert.match(wrongCheck.checks[0].message, /bukan slip gaji/);
});
