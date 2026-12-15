#!/usr/bin/env node
/**
 * C3: berkas placeholder untuk dokumen dan foto properti data SIM.
 *
 * Seed (sql/02-seed.sql, 13-seed-handoff.sql, diperbaiki 16-fe-requests.sql)
 * hanya menulis baris database; berkasnya tidak pernah ada, sehingga unduh
 * dokumen/foto SIM menjawab 404. Skrip ini menulis berkas pengganti di
 * STORAGE_DIR untuk setiap kunci 'sim-*' yang belum ada:
 *
 *   *.pdf  -> PDF satu halaman bertuliskan jenis dokumen dan "CONTOH"
 *   *.png  -> PNG abu-abu 640x400
 *
 * STORAGE_PROVIDER=local menulis ke STORAGE_DIR; supabase mengunggah ke bucket
 * dengan kunci yang sama. Tidak pernah menimpa berkas yang sudah ada dan tidak
 * menyentuh kunci selain 'sim-*' (unggahan asli). Jalankan
 * SESUDAH sql/16-fe-requests.sql:
 *
 *   npm run seed:files
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

import env from '../src/config/env.js';
import { initDatabase, withConnection, closeDatabase, oracledb } from '../src/database/connection.js';

const CONTENT_TYPES = { '.pdf': 'application/pdf', '.png': 'image/png' };

/** Tujuan tulis: folder lokal atau bucket Supabase. write() -> true bila ditulis, false bila sudah ada. */
async function openTarget() {
  if (env.storage.provider === 'local') {
    const root = path.resolve(env.storage.directory);
    await fs.mkdir(root, { recursive: true });
    return {
      label: root,
      async write(key, content) {
        const file = path.resolve(root, key);
        // Kunci dari database tetap diperlakukan sebagai input: tidak boleh keluar dari root.
        if (path.dirname(file) !== root) return false;
        try {
          await fs.writeFile(file, content, { flag: 'wx' }); // wx: tidak menimpa
          return true;
        } catch (error) {
          if (error.code === 'EEXIST') return false;
          throw error;
        }
      },
    };
  }
  if (env.storage.provider === 'supabase') {
    const { createClient } = await import('@supabase/supabase-js');
    const { url, serviceRoleKey, bucket } = env.storage.supabase;
    const storage = createClient(url, serviceRoleKey).storage.from(bucket);
    return {
      label: `bucket ${bucket}`,
      async write(key, content) {
        if (!/^[A-Za-z0-9._-]+$/.test(key)) return false;
        const { error } = await storage.upload(key, content, {
          contentType: CONTENT_TYPES[path.extname(key).toLowerCase()] ?? 'application/octet-stream',
          upsert: false,
        });
        if (!error) return true;
        if (/exists|duplicate/i.test(error.message) || error.statusCode === '409') return false;
        throw new Error(`unggah ${key} gagal: ${error.message}`);
      },
    };
  }
  return null;
}

/** PDF 1.4 satu halaman A4 dengan beberapa baris teks Helvetica. */
function placeholderPdf(lines) {
  const escape = (text) => text.replace(/[\\()]/g, (c) => `\\${c}`);
  const content = [
    'BT /F1 28 Tf 72 760 Td',
    ...lines.map((line, index) => `${index === 0 ? '' : '0 -40 Td '}(${escape(line)}) Tj`),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** PNG RGB polos. */
function placeholderPng(width = 640, height = 400, [r, g, b] = [214, 219, 226]) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])));
    return Buffer.concat([length, Buffer.from(type, 'ascii'), data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bit, RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const DOC_LABELS = {
  KTP: 'KTP',
  NPWP: 'NPWP',
  SLIP_GAJI: 'Slip Gaji',
  REKENING_KORAN: 'Rekening Koran',
};

function placeholderFor(key, docType) {
  const extension = path.extname(key).toLowerCase();
  if (extension === '.pdf') {
    return placeholderPdf([`${DOC_LABELS[docType] ?? 'Dokumen'} - CONTOH`, 'Data simulasi BHAP, bukan dokumen asli.', key]);
  }
  if (extension === '.png') return placeholderPng();
  return null;
}

async function rows(conn) {
  const options = { outFormat: oracledb.OUT_FORMAT_OBJECT };
  const documents = await conn.execute(
    `SELECT file_url AS key, doc_type FROM gry_documents WHERE file_url LIKE 'sim-%'`,
    {},
    options
  );
  const images = await conn.execute(
    `SELECT url AS key, NULL AS doc_type FROM gry_property_images WHERE url LIKE 'sim-%'`,
    {},
    options
  );
  return [...documents.rows, ...images.rows];
}

async function main() {
  const target = await openTarget();
  if (!target) {
    console.log(`STORAGE_PROVIDER=${env.storage.provider} tidak didukung, dilewati.`);
    return;
  }

  await initDatabase({ ...env.database, poolMin: 0, poolMax: 1 });
  let written = 0;
  let skipped = 0;
  try {
    const targets = await withConnection(rows);
    for (const { KEY: key, DOC_TYPE: docType } of targets) {
      const content = placeholderFor(key, docType);
      if (content && (await target.write(key, content))) written++;
      else skipped++;
    }
    console.log(`Placeholder ditulis: ${written}, dilewati (sudah ada/tidak didukung): ${skipped}. Tujuan: ${target.label}`);
  } finally {
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error('Gagal membuat berkas placeholder:', error.message);
  process.exitCode = 1;
});
