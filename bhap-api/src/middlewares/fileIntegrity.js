/**
 * Pemeriksaan struktur berkas unggahan, setelah jenisnya dikenali fileType.js.
 *
 * Magic bytes hanya membuktikan beberapa byte pertama. Berkas terpotong atau
 * gambar 1x1 tetap lolos di sana tapi tidak pernah bisa dibaca petugas.
 *
 * PDF ber-/Encrypt sengaja tidak ditolak: rekening koran dan slip gaji yang
 * hanya dibatasi cetak/edit juga memakainya dan tetap bisa dibuka. Fungsi murni: tidak membaca isi dokumen (itu tugas
 * rules/documentContentCheck.js).
 */
const REASON = Object.freeze({
  CORRUPTED: 'CORRUPTED',
  IMAGE_TOO_SMALL: 'IMAGE_TOO_SMALL',
});

/** @returns {{width: number, height: number}|null} null bila strukturnya rusak */
function pngSize(buffer) {
  // 8 byte tanda + chunk IHDR (panjang 13) wajib paling depan, IEND penutup.
  if (buffer.length < 45 || buffer.toString('latin1', 12, 16) !== 'IHDR') return null;
  if (buffer.lastIndexOf('IEND', undefined, 'latin1') < 0) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** @returns {{width: number, height: number}|null} */
function jpegSize(buffer) {
  // Penanda akhir gambar. Kamera boleh menambah data sesudahnya.
  if (buffer.lastIndexOf(Buffer.from([0xff, 0xd9])) < 0) return null;

  let offset = 2;
  while (offset + 9 <= buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    if (marker === 0xff) {
      offset += 1; // byte pengisi
      continue;
    }
    // SOF0..SOF15 menyimpan ukuran, kecuali C4 (DHT), C8 (JPG), CC (DAC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

/**
 * @param {Buffer} buffer
 * @param {string} mimeType  hasil detectMimeType
 * @param {{ minImageSide?: number }} [options] sisi terpendek minimal (piksel)
 * @returns {string|null} alasan penolakan, atau null bila berkas layak
 */
function findFileIssue(buffer, mimeType, { minImageSide = 1 } = {}) {
  if (mimeType === 'application/pdf') return buffer.includes('%%EOF') ? null : REASON.CORRUPTED;

  const size = mimeType === 'image/png' ? pngSize(buffer) : jpegSize(buffer);
  if (!size || size.width === 0 || size.height === 0) return REASON.CORRUPTED;
  return Math.min(size.width, size.height) < minImageSide ? REASON.IMAGE_TOO_SMALL : null;
}

export { findFileIssue };
