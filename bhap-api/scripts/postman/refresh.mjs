// Memperbarui contoh respons Postman collection dari awal sampai akhir:
//   1. run-collection.mjs              jalankan semua request lewat gateway, simpan respons
//   2. add-error-examples.cjs          contoh 422 I1
//   3. add-prediction-examples.mjs     skenario I6
//   4. add-document-check-examples.mjs skenario pemeriksaan dokumen nasabah
//   5. add-extract-examples.mjs        skenario OCR saat unggah (J0)
//   6. add-upload-examples.mjs         logo developer dan 422 isi file (E4-E6, F7, J1)
//   7. add-announcement-examples.mjs   skenario pengumuman (R)
//   8. add-approver-akad-examples.mjs  error L1/L3 dan akad & SPK (AK1-AK4)
//   9. add-firebase-examples.mjs       token Firebase sinkron favorit (N7)
//  10. capture-live-examples.mjs       ganti contoh error dengan respons asli server
//  11. mask-tokens.cjs                 samarkan token di contoh
//
// Butuh auth, bhap-api, notification, dan gateway menyala, dan MENGUBAH data
// dev DB (membuat nasabah, pengajuan, dst). Jangan arahkan ke production.
//
// Pemakaian (dari folder bhap-api): npm run postman:refresh
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '..', '..');
const collection = process.argv[2] ?? path.resolve(apiDir, '..', 'BHAP API v1 (Handoff).postman_collection.json');

const steps = [
  ['run-collection.mjs', [collection]],
  ['add-error-examples.cjs', [collection]],
  ['add-prediction-examples.mjs', [collection, apiDir]],
  ['add-document-check-examples.mjs', [collection, apiDir]],
  ['add-extract-examples.mjs', [collection, apiDir]],
  ['add-upload-examples.mjs', [collection, apiDir]],
  ['add-announcement-examples.mjs', [collection, apiDir]],
  ['add-approver-akad-examples.mjs', [collection, apiDir]],
  ['add-firebase-examples.mjs', [collection, apiDir]],
  ['capture-live-examples.mjs', [collection]],
  ['mask-tokens.cjs', [collection]],
];
for (const [script, args] of steps) {
  console.log(`\n== ${script}`);
  execFileSync(process.execPath, [path.join(here, script), ...args], { cwd: apiDir, stdio: 'inherit' });
}
