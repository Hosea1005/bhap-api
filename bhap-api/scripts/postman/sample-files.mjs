// Berkas contoh yang lolos validasi unggahan, dibuat di memori. Isinya fiktif
// dan diberi tanda SPECIMEN; dipakai Postman runner dan test.
import { crc32, deflateSync } from 'node:zlib';

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** PNG abu-abu polos. */
export function samplePng(width = 640, height = 480) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 8 bit, grayscale
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width, 0xc8)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Kerangka JPEG (SOI, SOF0, EOI): cukup untuk validasi struktur, tanpa gambar. */
export function sampleJpeg(width = 640, height = 480) {
  const sof = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}

const DOCUMENT_LINES = {
  KTP: [
    'PROVINSI DKI JAKARTA', 'KOTA JAKARTA PUSAT', 'KARTU TANDA PENDUDUK (SPECIMEN)',
    'NIK : 3171234567890001', 'Nama : NASABAH POSTMAN', 'Tempat/Tgl Lahir : JAKARTA, 12-03-1995',
    'Jenis Kelamin : LAKI-LAKI', 'Alamat : JL. CONTOH NO. 1', 'RT/RW : 001/002', 'Kel/Desa : MENTENG',
    'Kecamatan : MENTENG', 'Agama : ISLAM', 'Status Perkawinan : BELUM KAWIN',
    'Pekerjaan : KARYAWAN SWASTA', 'Kewarganegaraan : WNI', 'Berlaku Hingga : SEUMUR HIDUP',
  ],
  NPWP: [
    'KEMENTERIAN KEUANGAN REPUBLIK INDONESIA', 'DIREKTORAT JENDERAL PAJAK', 'KARTU NPWP (SPECIMEN)',
    'NPWP : 12.345.678.9-012.000', 'NASABAH POSTMAN', 'JL. CONTOH NO. 1, MENTENG, JAKARTA PUSAT',
    'KPP PRATAMA JAKARTA MENTENG',
  ],
  SLIP_GAJI: [
    'PT CONTOH SEJAHTERA (SPECIMEN)', 'SLIP GAJI KARYAWAN', 'Periode : November 2026',
    'Nama : NASABAH POSTMAN', 'Jabatan : Staf', 'Gaji Pokok : 13.000.000', 'Tunjangan : 2.000.000',
    'Total Pendapatan (Bruto) : 15.000.000', 'Potongan PPh 21 dan BPJS : 1.750.000',
    'Gaji Bersih (Take Home Pay) : 13.250.000',
  ],
  REKENING_KORAN: [
    'BANK CONTOH (SPECIMEN)', 'REKENING KORAN / MUTASI REKENING', 'Periode : 01-11-2026 s.d. 30-11-2026',
    'Nama : NASABAH POSTMAN', 'No. Rekening : 0000000001', 'Tanggal     Keterangan      Debit      Kredit      Saldo',
    '01-11-2026  SALDO AWAL                               5.000.000',
    '25-11-2026  GAJI                       13.250.000   18.250.000',
    '28-11-2026  TARIK TUNAI     1.000.000               17.250.000',
  ],
};

/** PDF satu halaman berisi teks contoh untuk docType. */
export function sampleDocumentPdf(docType) {
  const lines = DOCUMENT_LINES[docType];
  if (!lines) throw new Error(`tidak ada contoh untuk ${docType}`);
  const text = lines.map((line) => `(${line.replace(/[\\()]/g, '\\$&')}) Tj T*`).join('\n');
  const stream = `BT /F1 13 Tf 22 TL 50 780 Td\n${text}\nET`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => {
    const at = pdf.length;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
