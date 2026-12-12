// Kirim satu push uji langsung ke sebuah token FCM, tanpa bhap-api/RabbitMQ.
// Untuk memastikan Firebase (service account + token) beres sebelum menguji alur penuh.
//
// Pemakaian: npm run push:test -- <token FCM>
// Butuh PUSH_PROVIDER=fcm dan FIREBASE_SERVICE_ACCOUNT_FILE di .env.
import 'dotenv/config';
import fs from 'node:fs';

import FcmPushSender from '../src/push/FcmPushSender.js';
import { maskToken } from '../src/push/PushSender.js';

const token = process.argv[2];
if (!token) {
  console.error('Pemakaian: npm run push:test -- <token FCM>');
  process.exit(1);
}
const file = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
if (!file) {
  console.error('FIREBASE_SERVICE_ACCOUNT_FILE belum diisi di .env.');
  process.exit(1);
}

const sender = new FcmPushSender(JSON.parse(fs.readFileSync(file, 'utf8')));
const result = await sender.send([{ pushToken: token, platform: 'android' }], {
  title: 'Uji push BHAP',
  body: `Push uji terkirim ${new Date().toLocaleTimeString('id-ID')}. Kalau ini muncul, Firebase sudah siap.`,
  data: { type: 'TEST', applicationsId: '0' },
});

const show = (items) => items.map((t) => `${maskToken(t.pushToken)} ${t.reason}`);
if (result.sent > 0) console.log('Terkirim. Cek notifikasi di perangkat/browser.');
else console.log('Tidak terkirim:', JSON.stringify({ invalid: show(result.invalid), failed: show(result.failed) }, null, 2));
process.exit(result.sent > 0 ? 0 : 1);
