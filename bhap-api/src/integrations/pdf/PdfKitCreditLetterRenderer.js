import PDFDocument from 'pdfkit';

/**
 * Pembuat PDF SPK (Surat Persetujuan Kredit) dengan pdfkit: tanpa browser di
 * server (keputusan 35 §13 no. 1). Menerima data yang SUDAH disusun dan
 * disamarkan oleh AkadService; di sini hanya tata letak.
 *
 * Isi (35 §8): kepala, nasabah, properti, kredit, jadwal akad, catatan
 * petugas, penutup. Catatan internal analis/pemutus dan skor tidak pernah
 * diterima, jadi tidak mungkin tercetak.
 *
 * Font standar PDF (Helvetica) memakai WinAnsi: teks di luar Latin-1 diganti
 * '?' oleh pdfkit, jadi data dibersihkan dulu di toLatin1.
 */
const COLOR = Object.freeze({ primary: '#005E6A', accent: '#F15A23', muted: '#555555', line: '#DDDDDD' });

function toLatin1(value) {
  return String(value ?? '-')
    .normalize('NFKD')
    .replace(/[•·]/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '');
}

class PdfKitCreditLetterRenderer {
  /**
   * @param {{
   *   letterNumber: string, version: number, applicationNumber: string,
   *   issuedAt: string, validUntil: string,
   *   applicant: {name: string, nikMasked: string, emailMasked: string},
   *   property: {name: string, address: string, price: string},
   *   credit: {plafon: string, downPayment: string, tenor: string, interestRate: string, installment: string},
   *   akad: {when: string, branch: string, branchAddress: string, notary: string},
   *   notes: string,
   *   approvedBy: string, issuedBy: string
   * }} letter
   * @returns {Promise<Buffer>}
   */
  async render(letter) {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 56,
      info: {
        Title: `${letter.letterNumber} v${letter.version}`,
        Author: 'BHAP by BNI (prototipe)',
        Subject: 'Surat Persetujuan Kredit',
      },
    });
    const chunks = [];
    const done = new Promise((resolve, reject) => {
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    this.#header(doc, letter);
    this.#section(doc, 'Nasabah', [
      ['Nama', letter.applicant.name],
      ['NIK', letter.applicant.nikMasked],
      ['Email', letter.applicant.emailMasked],
    ]);
    this.#section(doc, 'Properti', [
      ['Nama properti', letter.property.name],
      ['Alamat', letter.property.address],
      ['Harga', letter.property.price],
    ]);
    this.#section(doc, 'Kredit', [
      ['Plafon', letter.credit.plafon],
      ['Uang muka', letter.credit.downPayment],
      ['Tenor', letter.credit.tenor],
      ['Bunga per tahun', letter.credit.interestRate],
      ['Cicilan per bulan', letter.credit.installment],
    ]);
    this.#section(doc, 'Jadwal akad', [
      ['Waktu', letter.akad.when],
      ['Cabang', letter.akad.branch],
      ['Alamat cabang', letter.akad.branchAddress],
      ['Notaris', letter.akad.notary],
    ]);
    this.#heading(doc, 'Catatan');
    doc.font('Helvetica').fontSize(10).fillColor('black').text(toLatin1(letter.notes), { align: 'left' });
    doc.moveDown(1);

    this.#footer(doc, letter);
    doc.end();
    return done;
  }

  #header(doc, letter) {
    doc.font('Helvetica-Bold').fontSize(18).fillColor(COLOR.primary).text('BHAP by BNI');
    doc.font('Helvetica-Bold').fontSize(9).fillColor(COLOR.accent).text('Prototipe, bukan dokumen resmi BNI');
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(14).fillColor('black').text('SURAT PERSETUJUAN KREDIT (SPK)');
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(10).fillColor(COLOR.muted);
    doc.text(toLatin1(`Nomor surat: ${letter.letterNumber} (versi ${letter.version})`));
    doc.text(toLatin1(`Nomor pengajuan: ${letter.applicationNumber}`));
    doc.text(toLatin1(`Tanggal terbit: ${letter.issuedAt}`));
    doc.text(toLatin1(`Berlaku sampai: ${letter.validUntil} (30 hari)`));
    doc.moveDown(0.5);
    this.#rule(doc);
  }

  #heading(doc, title) {
    doc.moveDown(0.4);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(COLOR.primary).text(title.toUpperCase());
    doc.moveDown(0.2);
  }

  #section(doc, title, rows) {
    this.#heading(doc, title);
    const labelWidth = 130;
    for (const [label, value] of rows) {
      const y = doc.y;
      doc.font('Helvetica').fontSize(10).fillColor(COLOR.muted).text(toLatin1(label), doc.page.margins.left, y, {
        width: labelWidth,
      });
      doc.font('Helvetica').fontSize(10).fillColor('black').text(toLatin1(value), doc.page.margins.left + labelWidth, y, {
        width: doc.page.width - doc.page.margins.left - doc.page.margins.right - labelWidth,
      });
      doc.moveDown(0.15);
    }
    doc.x = doc.page.margins.left;
  }

  #rule(doc) {
    const y = doc.y;
    doc.moveTo(doc.page.margins.left, y).lineTo(doc.page.width - doc.page.margins.right, y)
      .lineWidth(0.5).strokeColor(COLOR.line).stroke();
    doc.moveDown(0.5);
  }

  #footer(doc, letter) {
    this.#rule(doc);
    doc.font('Helvetica').fontSize(10).fillColor('black');
    doc.text(toLatin1(letter.approvedBy));
    doc.text(toLatin1(`Diterbitkan oleh: ${letter.issuedBy}`));
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(COLOR.primary)
      .text('Bawa dokumen asli saat akad. Tanda tangan dilakukan di cabang.');
  }
}

export default PdfKitCreditLetterRenderer;
