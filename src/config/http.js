/** Batasan milik lapisan HTTP, bukan aturan bisnis. */

const UPLOAD = Object.freeze({
  // Dokumen nasabah: PDF/JPG/PNG. Foto listing: JPG/PNG.
  documentMimeTypes: Object.freeze(['image/jpeg', 'image/png', 'application/pdf']),
  imageMimeTypes: Object.freeze(['image/jpeg', 'image/png']),
  extensionByMime: Object.freeze({
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'application/pdf': '.pdf',
  }),
});

const PAGINATION = Object.freeze({
  defaultPage: 1,
  defaultPageSize: 20,
  maxPageSize: 100,
});

export { UPLOAD, PAGINATION };
