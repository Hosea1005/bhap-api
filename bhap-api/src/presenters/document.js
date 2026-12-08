/**
 * fileUrl adalah kunci internal penyimpanan. Berkas hanya keluar lewat
 * GET /applications/:id/documents/:docId/file, jadi kuncinya tidak dikirim.
 */
function presentDocument({ fileUrl, ...document }) {
  return document;
}

export { presentDocument };
