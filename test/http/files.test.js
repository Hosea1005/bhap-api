'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

// Hanya supaya config/env lolos; test ini tidak menyentuh database.
Object.assign(process.env, {
  JWT_SECRET: 'x'.repeat(40),
  DB_USER: 'test',
  DB_PASSWORD: 'test',
  DB_CONNECT_STRING: 'test',
});

const { createApp } = require('../../src/main/app');
const { buildContainer } = require('../../src/main/container');
const { normalizeUploadedFile } = require('../../src/interfaces/http/middlewares/upload');
const { UPLOAD } = require('../../src/interfaces/http/constants');

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const PDF = Buffer.from('%PDF-1.7\n');

function upload(allowed, buffer, claimedType) {
  const req = { file: { buffer, mimetype: claimedType, size: buffer.length } };
  let error;
  normalizeUploadedFile(allowed)(req, {}, (e) => (error = e));
  return { error, file: req.uploadedFile };
}

test('dokumen: PDF dan JPG diterima, PNG ditolak', () => {
  assert.equal(upload(UPLOAD.documentMimeTypes, PDF, 'application/pdf').file.extension, '.pdf');
  assert.equal(upload(UPLOAD.documentMimeTypes, JPG, 'image/jpeg').file.extension, '.jpg');
  assert.equal(upload(UPLOAD.documentMimeTypes, PNG, 'image/png').error.code, 'FILE_TYPE_UNSUPPORTED');
});

test('foto listing: JPG dan PNG diterima, PDF ditolak', () => {
  assert.equal(upload(UPLOAD.imageMimeTypes, PNG, 'image/png').file.extension, '.png');
  assert.equal(upload(UPLOAD.imageMimeTypes, PDF, 'application/pdf').error.code, 'FILE_TYPE_UNSUPPORTED');
});

test('jenis ditentukan dari isi berkas, bukan dari header klien', () => {
  const disguised = upload(UPLOAD.documentMimeTypes, Buffer.from('<html></html>'), 'image/jpeg');
  assert.equal(disguised.error.code, 'FILE_TYPE_UNSUPPORTED');
  assert.equal(upload(UPLOAD.documentMimeTypes, PDF, 'image/jpeg').file.mimeType, 'application/pdf');
});

test('foto properti: URL di response bisa dibuka tanpa login', async (t) => {
  const container = buildContainer();
  const image = { propertyImagesId: 9, propertiesId: 3, url: 'property-3-abc.png', isPrimary: true };
  const { useCases } = container;
  useCases.listPropertyImages.execute = async () => [image];
  useCases.searchProperties.execute = async () => ({
    items: [{ propertiesId: 3, primaryImageId: 9 }, { propertiesId: 4, primaryImageId: null }],
    total: 2,
  });
  Object.assign(useCases.getPropertyImageFile, {
    propertyImages: { findById: async () => image },
    fileStorage: { readStream: async () => Readable.from([PNG]) },
  });

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const host = `http://127.0.0.1:${server.address().port}`;
  const json = async (url) => (await fetch(host + url)).json();

  const expected = '/api/v1/properties/3/images/9/file';
  const [listed] = (await json('/api/v1/properties/3/images')).data;
  assert.equal(listed.url, expected);

  const found = (await json('/api/v1/properties')).data;
  assert.equal(found[0].primaryImageUrl, expected);
  assert.equal(found[1].primaryImageUrl, null);
  assert.equal('primaryImageId' in found[0], false);

  const response = await fetch(host + listed.url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);

  // Hapus properti tetap butuh token.
  const removal = await fetch(`${host}/api/v1/properties/3`, { method: 'DELETE' });
  assert.equal(removal.status, 401);
});
