'use strict';

/**
 * Alur peninjauan: unggah dan verifikasi dokumen, credit scoring, keputusan.
 *
 * Ini bagian yang paling berisiko ditulis salah, karena hampir setiap langkah
 * mengubah lebih dari satu tabel. Pola transaksinya mengikuti 06-transaksi.sql
 * Skenario A: UPDATE bersyarat lebih dulu, periksa jumlah baris terpengaruh,
 * baru lanjut ke INSERT -- dan batalkan semuanya kalau syaratnya tidak
 * terpenuhi.
 */

const UploadDocument = require('./UploadDocument');
const ListDocuments = require('./ListDocuments');
const DownloadDocument = require('./DownloadDocument');
const VerifyDocument = require('./VerifyDocument');

module.exports = {
  UploadDocument,
  ListDocuments,
  DownloadDocument,
  VerifyDocument,
};
