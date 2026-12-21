import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import { normalizeUploadedFile } from '../../src/middlewares/upload.js';
import { UPLOAD } from '../../src/config/http.js';
import { sampleDocumentPdf, sampleJpeg, samplePng } from '../../scripts/postman/sample-files.mjs';

const JPG = sampleJpeg();
const PNG = samplePng();
const PDF = sampleDocumentPdf('KTP');

function upload(allowed, buffer, claimedType, options) {
  const req = { file: { buffer, mimetype: claimedType, size: buffer.length } };
  let error;
  normalizeUploadedFile(allowed, options)(req, {}, (e) => (error = e));
  return { error, file: req.uploadedFile };
}

test('dokumen: PDF, JPG, dan PNG diterima', () => {
  assert.equal(upload(UPLOAD.documentMimeTypes, PDF, 'application/pdf').file.extension, '.pdf');
  assert.equal(upload(UPLOAD.documentMimeTypes, JPG, 'image/jpeg').file.extension, '.jpg');
  assert.equal(upload(UPLOAD.documentMimeTypes, PNG, 'image/png').file.extension, '.png');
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

test('berkas terpotong atau hanya berisi header ditolak', () => {
  for (const broken of [
    JPG.subarray(0, -2),
    PNG.subarray(0, -12),
    PDF.subarray(0, -10),
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
    Buffer.from('%PDF-1.7\n'),
  ]) {
    const { error, file } = upload(UPLOAD.documentMimeTypes, broken);
    assert.equal(error.code, 'FILE_CONTENT_INVALID');
    assert.equal(error.details.reason, 'CORRUPTED');
    assert.equal(file, undefined);
  }
});

test('gambar di bawah resolusi minimum ditolak, tepat di batas diterima', () => {
  const options = { minImageSide: 300 };
  for (const make of [sampleJpeg, samplePng]) {
    const small = upload(UPLOAD.documentMimeTypes, make(1000, 299), '', options);
    assert.deepEqual(small.error.details, { field: 'file', reason: 'IMAGE_TOO_SMALL', minImageSide: 300 });
    assert.equal(upload(UPLOAD.documentMimeTypes, make(300, 1000), '', options).error, undefined);
  }
});

test('foto properti: URL di response bisa dibuka tanpa login', async (t) => {
  const container = await buildContainer();
  const image = { propertyImagesId: 9, propertiesId: 3, url: 'property-3-abc.png', isPrimary: true };
  const { propertyService, propertyImageService } = container.services;
  propertyImageService.listPropertyImages = async () => [image];
  propertyService.searchProperties = async () => ({
    items: [{ propertiesId: 3, primaryImageId: 9 }, { propertiesId: 4, primaryImageId: null }],
    total: 2,
  });
  Object.assign(propertyImageService, {
    propertyImages: { findById: async () => image },
    fileStorage: { readStream: async () => Readable.from([PNG]) },
  });

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const host = `http://127.0.0.1:${server.address().port}`;
  const json = async (url) => (await fetch(host + url)).json();

  const expected = '/api/v1/properties/3/images/9/file';
  const [listed] = (await json('/api/v1/properties/3/images')).data;
  assert.equal(listed.imageUrl, expected);
  assert.equal(listed.propertyImagesId, 9);
  assert.equal(listed.isPrimary, true);

  const found = (await json('/api/v1/properties')).data;
  assert.equal(found[0].primaryImageUrl, expected);
  assert.equal(found[1].primaryImageUrl, null);
  assert.equal('primaryImageId' in found[0], false);

  const response = await fetch(host + listed.imageUrl);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);

  // Hapus properti tetap butuh token.
  const removal = await fetch(`${host}/api/v1/properties/3`, { method: 'DELETE' });
  assert.equal(removal.status, 401);
});
