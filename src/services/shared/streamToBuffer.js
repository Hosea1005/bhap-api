/**
 * Mengumpulkan seluruh isi stream menjadi satu Buffer.
 *
 * Dibutuhkan karena FileStorage.readStream() mengembalikan stream (cocok
 * untuk endpoint unduh yang mengalirkannya ke response), sedangkan ekstraksi
 * AI butuh seluruh isinya sekaligus untuk dikirim sebagai base64. Dokumen di
 * sini (KTP, NPWP, slip gaji) dibatasi MAX_UPLOAD_BYTES, jadi menampungnya
 * penuh di memori aman untuk tindakan yang dipicu satu staf, satu dokumen.
 */
async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export { streamToBuffer };
