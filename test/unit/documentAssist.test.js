import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { evaluateExtraction } from '../../src/rules/documentMatch.js';
import DocumentService from '../../src/services/documentService.js';
import { AiUnavailableError, NotFoundError } from '../../src/errors/index.js';
import Application from '../../src/models/Application.js';

/**
 * documentMatch adalah logika murni (tidak memanggil AI, tidak menyentuh
 * database): diuji langsung dengan input/ouput, tanpa fake apa pun.
 */

test('evaluateExtraction KTP: tanggal lahir dan nama cocok -> MATCH', () => {
  const result = evaluateExtraction({
    docType: 'KTP',
    fields: { nik: '1234567890123456', name: 'Andi Wijaya', birthDate: '1992-01-01' },
    application: { birthDate: '1992-01-01' },
    applicant: { name: 'Andi Wijaya' },
  });
  assert.equal(result.suggestion, 'MATCH');
  assert.ok(result.findings.every((f) => f.severity === 'info'));
});

test('evaluateExtraction KTP: tanggal lahir beda -> REVIEW_NEEDED', () => {
  const result = evaluateExtraction({
    docType: 'KTP',
    fields: { name: 'Andi Wijaya', birthDate: '1990-05-05' },
    application: { birthDate: '1992-01-01' },
    applicant: { name: 'Andi Wijaya' },
  });
  assert.equal(result.suggestion, 'REVIEW_NEEDED');
  const birthFinding = result.findings.find((f) => f.field === 'birthDate');
  assert.equal(birthFinding.severity, 'high');
});

test('evaluateExtraction slip gaji: dalam toleransi -> MATCH', () => {
  const result = evaluateExtraction({
    docType: 'SLIP_GAJI',
    fields: { monthlyIncome: 19_500_000 },
    application: { monthlyIncome: 20_000_000 },
  });
  assert.equal(result.suggestion, 'MATCH');
});

test('evaluateExtraction slip gaji: selisih jauh -> REVIEW_NEEDED', () => {
  const result = evaluateExtraction({
    docType: 'SLIP_GAJI',
    fields: { monthlyIncome: 8_000_000 },
    application: { monthlyIncome: 20_000_000 },
  });
  assert.equal(result.suggestion, 'REVIEW_NEEDED');
});

test('evaluateExtraction slip gaji: isLikelyPayslip false -> REVIEW_NEEDED dengan finding documentType', () => {
  const result = evaluateExtraction({
    docType: 'SLIP_GAJI',
    fields: { isLikelyPayslip: false, monthlyIncome: null },
    application: { monthlyIncome: 20_000_000 },
  });
  assert.equal(result.suggestion, 'REVIEW_NEEDED');
  const docFinding = result.findings.find((f) => f.field === 'documentType');
  assert.equal(docFinding.severity, 'high');
});

test('evaluateExtraction slip gaji: gaji bruto tercatat lebih kecil dari bersih -> finding grossIncome', () => {
  const result = evaluateExtraction({
    docType: 'SLIP_GAJI',
    fields: { grossIncome: 10_000_000, monthlyIncome: 15_000_000 },
    application: { monthlyIncome: 15_000_000 },
  });
  const grossFinding = result.findings.find((f) => f.field === 'grossIncome');
  assert.equal(grossFinding.severity, 'low');
});

test('evaluateExtraction: confidence low -> REVIEW_NEEDED walau semua field cocok', () => {
  const result = evaluateExtraction({
    docType: 'KTP',
    fields: { nik: '1234567890123456', name: 'Andi Wijaya', birthDate: '1992-01-01' },
    application: { birthDate: '1992-01-01' },
    applicant: { name: 'Andi Wijaya' },
    confidence: 'low',
  });
  assert.equal(result.suggestion, 'REVIEW_NEEDED');
  const confidenceFinding = result.findings.find((f) => f.field === 'extractionConfidence');
  assert.equal(confidenceFinding.severity, 'medium');
});

test('evaluateExtraction: confidence high tidak menambah finding tambahan', () => {
  const result = evaluateExtraction({
    docType: 'KTP',
    fields: { nik: '1234567890123456', name: 'Andi Wijaya', birthDate: '1992-01-01' },
    application: { birthDate: '1992-01-01' },
    applicant: { name: 'Andi Wijaya' },
    confidence: 'high',
  });
  assert.equal(result.suggestion, 'MATCH');
  assert.equal(result.findings.find((f) => f.field === 'extractionConfidence'), undefined);
});

test('evaluateExtraction: field tidak terbaca tetap menghasilkan finding, bukan error', () => {
  const result = evaluateExtraction({
    docType: 'NPWP',
    fields: {},
    application: {},
  });
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].severity, 'low');
});

/**
 * AssistDocumentVerification: service diuji dengan repository & AI service
 * tiruan, tanpa database maupun panggilan jaringan sungguhan.
 */

function fakeApplication(overrides = {}) {
  return new Application({
    applicationsId: 1,
    appUsersId: 7,
    propertiesId: 3,
    status: 'DOCUMENT_REVIEW',
    monthlyInstallment: 3_000_000,
    monthlyIncome: 20_000_000,
    dpPercentage: 20,
    employmentStatus: 'KARYAWAN_TETAP',
    employmentDurationMonths: 60,
    birthDate: '1992-01-01',
    ...overrides,
  });
}

function fakeDocument(overrides = {}) {
  return {
    documentsId: 5,
    applicationsId: 1,
    docType: 'KTP',
    fileUrl: 'ktp-abc.jpg',
    mimeType: 'image/jpeg',
    ...overrides,
  };
}

function fakeDeps(overrides = {}) {
  return {
    applications: { findById: async () => fakeApplication() },
    documents: { findById: async () => fakeDocument() },
    users: { findById: async () => ({ appUsersId: 7, name: 'Andi Wijaya' }) },
    fileStorage: { readStream: async () => Readable.from([Buffer.from('fake-bytes')]) },
    documentExtractionService: {
      extract: async () => ({
        fields: { name: 'Andi Wijaya', birthDate: '1992-01-01' },
        confidence: 'high',
        warnings: [],
      }),
    },
    ...overrides,
  };
}

test('AssistDocumentVerification: tanpa documentExtractionService -> AiUnavailableError', async () => {
  const service = new DocumentService(fakeDeps({ documentExtractionService: null }));
  await assert.rejects(
    () => service.assistDocumentVerification({ applicationsId: 1, documentsId: 5 }),
    AiUnavailableError
  );
});

test('AssistDocumentVerification: pengajuan tidak ditemukan -> NotFoundError', async () => {
  const service = new DocumentService(
    fakeDeps({ applications: { findById: async () => null } })
  );
  await assert.rejects(
    () => service.assistDocumentVerification({ applicationsId: 999, documentsId: 5 }),
    NotFoundError
  );
});

test('AssistDocumentVerification: dokumen bukan milik pengajuan -> NotFoundError', async () => {
  const service = new DocumentService(
    fakeDeps({ documents: { findById: async () => fakeDocument({ applicationsId: 999 }) } })
  );
  await assert.rejects(
    () => service.assistDocumentVerification({ applicationsId: 1, documentsId: 5 }),
    NotFoundError
  );
});

test('AssistDocumentVerification: jalur sukses tidak menyentuh dokumen', async () => {
  const deps = fakeDeps({
    documents: {
      findById: async () => fakeDocument(),
      // Sengaja tidak menyediakan verify/update -- kalau service pernah
      // memanggilnya, test akan gagal dengan "is not a function".
    },
  });
  const service = new DocumentService(deps);
  const result = await service.assistDocumentVerification({ applicationsId: 1, documentsId: 5 });

  assert.equal(result.documentsId, 5);
  assert.equal(result.docType, 'KTP');
  assert.equal(result.suggestion, 'MATCH');
});

async function assist({ docType, fields, confidence = 'high', updateIdentity }) {
  const saved = [];
  const service = new DocumentService(
    fakeDeps({
      documents: { findById: async () => fakeDocument({ docType }) },
      users: {
        findById: async () => ({ appUsersId: 7, name: 'Andi Wijaya' }),
        updateIdentity: updateIdentity ?? (async (...args) => saved.push(args)),
      },
      documentExtractionService: { extract: async () => ({ fields, confidence, warnings: [] }) },
    })
  );
  const result = await service.assistDocumentVerification({ applicationsId: 1, documentsId: 5 });
  return { result, saved };
}

test('ekstraksi KTP disimpan ke profil pemohon, juga saat confidence low', async () => {
  const { result, saved } = await assist({
    docType: 'KTP',
    confidence: 'low',
    fields: { nik: '3171 2345 6789 0001', name: 'Andi W', birthDate: '1992-02-30', rtRw: '001/002' },
  });
  assert.equal(result.savedToProfile, true);
  // Tanggal mustahil dibuang; nama dokumen tidak menimpa nama akun.
  assert.deepEqual(saved, [[7, 'KTP', { ktpName: 'Andi W', rtRw: '001/002', nik: '3171234567890001' }]]);
});

test('ekstraksi NPWP disimpan; slip gaji dan hasil kosong tidak', async () => {
  const npwp = await assist({ docType: 'NPWP', fields: { npwp: '09.254.294.3-407.000', name: 'ANDI' } });
  assert.deepEqual(npwp.saved, [[7, 'NPWP', { npwpName: 'ANDI', npwpNumber: '09.254.294.3-407.000' }]]);

  for (const [docType, fields] of [['SLIP_GAJI', { name: 'Andi', monthlyIncome: 1 }], ['KTP', { nik: '12' }]]) {
    const { result, saved } = await assist({ docType, fields });
    assert.equal(result.savedToProfile, false);
    assert.deepEqual(saved, []);
  }
});

test('gagal menyimpan tidak menggagalkan saran, tetapi dilaporkan', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { result } = await assist({
    docType: 'KTP',
    fields: { name: 'Andi Wijaya' },
    updateIdentity: async () => {
      throw new Error('ORA-00904');
    },
  });
  assert.equal(result.savedToProfile, false);
  assert.ok(result.findings);
});

test('AssistDocumentVerification: confidence low dari AI tetap diteruskan ke evaluateExtraction -> REVIEW_NEEDED', async () => {
  const deps = fakeDeps({
    documentExtractionService: {
      extract: async () => ({
        fields: { name: 'Andi Wijaya', birthDate: '1992-01-01' },
        confidence: 'low',
        warnings: ['Foto buram.'],
      }),
    },
  });
  const service = new DocumentService(deps);
  const result = await service.assistDocumentVerification({ applicationsId: 1, documentsId: 5 });

  assert.equal(result.extractionConfidence, 'low');
  assert.equal(result.suggestion, 'REVIEW_NEEDED');
});
