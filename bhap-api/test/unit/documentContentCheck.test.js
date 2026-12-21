import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import DocumentService from '../../src/services/documentService.js';
import { findContentIssue } from '../../src/rules/documentContentCheck.js';
import { toUploadExtraction } from '../../src/rules/uploadExtraction.js';

test('ditolak hanya bila AI yakin isinya bukan jenis yang dipilih', () => {
  const issue = (detectedType, confidence) => findContentIssue({ docType: 'KTP', detectedType, confidence });
  assert.equal(issue('KTP', 'high'), null);
  assert.deepEqual(issue('OTHER', 'high'), { reason: 'DOCUMENT_MISMATCH', detectedType: 'OTHER' });
  assert.deepEqual(issue('NPWP', 'medium'), { reason: 'DOCUMENT_MISMATCH', detectedType: 'NPWP' });
  assert.deepEqual(issue('UNREADABLE', 'high'), { reason: 'UNREADABLE', detectedType: 'UNREADABLE' });
  assert.equal(issue('OTHER', 'low'), null);
  assert.equal(issue('PASPOR', 'high'), null);
  assert.equal(issue(null, undefined), null);
});

function service({ classify, checkUploadContent = true }) {
  const saved = [];
  const instance = new DocumentService({
    applications: { findById: async () => ({ applicationsId: 1, status: 'DOCUMENT_VERIFICATION', isOwnedBy: () => true }) },
    documents: { create: async (doc) => ({ documentsId: 5, ...doc }) },
    statusHistory: { create: async () => {} },
    fileStorage: { save: async (buffer) => { saved.push(buffer); return { storageKey: 'k', size: buffer.length }; } },
    unitOfWork: { run: (work) => work({}) },
    documentExtractionService: classify ? { classify } : null,
    checkUploadContent,
  });
  const file = { buffer: Buffer.from('x'), size: 1, mimeType: 'image/png', extension: '.png' };
  const upload = () => instance.uploadDocument({ actor: { appUsersId: 7 }, applicationsId: 1, docType: 'KTP', file });
  return { upload, saved };
}

test('J1: dokumen salah jenis ditolak sebelum disimpan', async () => {
  const { upload, saved } = service({ classify: async () => ({ detectedType: 'OTHER', confidence: 'high' }) });
  await assert.rejects(upload, (error) => {
    assert.equal(error.code, 'FILE_CONTENT_INVALID');
    assert.deepEqual(error.details, { field: 'file', reason: 'DOCUMENT_MISMATCH', docType: 'KTP', detectedType: 'OTHER' });
    return true;
  });
  assert.equal(saved.length, 0);
});

test('J1: sesuai, AI gagal, AI tidak ada, atau pemeriksaan dimatikan -> tetap disimpan', async () => {
  const mismatch = async () => ({ detectedType: 'OTHER', confidence: 'high' });
  for (const deps of [
    { classify: async () => ({ detectedType: 'KTP', confidence: 'high' }) },
    { classify: async () => { throw new Error('timeout'); } },
    { classify: null },
    { classify: mismatch, checkUploadContent: false },
  ]) {
    const { upload, saved } = service(deps);
    await upload();
    assert.equal(saved.length, 1);
  }
});

test('J0: berkas jenis lain ditandai matchesDocType false dan tidak readable', () => {
  const run = (detectedType) =>
    toUploadExtraction({ docType: 'KTP', extraction: { fields: { name: 'Budi' }, confidence: 'high', detectedType } });
  assert.deepEqual([run('NPWP').readable, run('NPWP').matchesDocType], [false, false]);
  assert.deepEqual([run('KTP').readable, run('KTP').matchesDocType], [true, true]);
  assert.deepEqual([run(undefined).readable, run(undefined).matchesDocType], [true, null]);
});
