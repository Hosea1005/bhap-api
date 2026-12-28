// Request "N7 · Token Firebase (sinkron favorit)" dan contoh responsnya.
// Dihasilkan dari aplikasi Express yang sama dengan server; token BHAP dan
// penanda tangan Firebase diganti tiruan, jadi tidak membaca service account,
// tidak membuka koneksi database, dan tidak menghubungi Firebase. Request
// ditambahkan ke folder N bila belum ada. Contoh sukses hanya ditambahkan bila
// belum ada hasil run asli.
//   node scripts/postman/add-firebase-examples.mjs <collection.json> .
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.LOKI_HOST = '';
process.env.LOG_LEVEL = 'fatal';

const [file, apiDir] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(path.join(apiDir, p)).href);
const { createApp } = await load('src/app.js');
const { buildContainer } = await load('src/container.js');
const { default: User } = await load('src/models/User.js');
const { default: FirebaseSessionService } = await load('src/services/firebaseSessionService.js');

const collection = JSON.parse(fs.readFileSync(file, 'utf8'));
const folder = collection.item.find((f) => f.name === 'N Notifikasi & perangkat');
if (!folder) throw new Error('folder "N Notifikasi & perangkat" tidak ada di collection');

const NAME = 'N7 · Token Firebase (sinkron favorit)';
const bearer = (variable) => ({ type: 'bearer', bearer: [{ key: 'token', value: `{{${variable}}}`, type: 'string' }] });
let item = folder.item.find((i) => i.name.startsWith('N7 ·'));
if (!item) {
  item = {
    name: NAME,
    event: [{
      listen: 'test',
      script: {
        type: 'text/javascript',
        exec: [
          '// 503 = server belum mengisi FIREBASE_SERVICE_ACCOUNT_FILE / FIREBASE_UID_PREFIX.',
          "pm.test('HTTP 200 atau 503', () => pm.expect(pm.response.code).to.be.oneOf([200, 503]));",
          'if (pm.response.code === 200) {',
          "  pm.test('uid berawalan dan berakhiran id akun', () => pm.expect(pm.response.json().data.uid).to.match(/^[a-z0-9-]+_[0-9]+$/));",
          '}',
        ],
      },
    }],
    request: {
      auth: bearer('applicantToken'),
      method: 'POST',
      header: [],
      url: { raw: '{{baseUrl}}/firebase/token', host: ['{{baseUrl}}'], path: ['firebase', 'token'] },
      description: [
        '**N7** · `POST /firebase/token`',
        '',
        '**Peran:** NASABAH',
        '',
        'Tanpa body. Menghasilkan custom token Firebase untuk akun yang login, supaya favorit (`favorite` di Firestore) sama di web dan semua HP.',
        '',
        '- `uid` = `{FIREBASE_UID_PREFIX}_{appUsersId}`, mis. `prod_7`; token memuat claim `bhapUserId`.',
        '- Aplikasi memanggil `signInWithCustomToken(token)`. Token berlaku 1 jam untuk ditukar; sesi Firebase setelahnya diperbarui SDK sendiri.',
        '- Id dokumen favorit wajib `{uid}_{propertyId}` dan `userId` = `bhapUserId` (firestore.rules).',
        '- 503 `SERVICE_UNAVAILABLE` bila server belum mengisi `FIREBASE_SERVICE_ACCOUNT_FILE` atau `FIREBASE_UID_PREFIX`.',
        '- Saat logout BHAP, panggil juga `signOut()` Firebase.',
      ].join('\n'),
    },
    response: [],
  };
  const after = folder.item.findIndex((i) => i.name.startsWith('N6 ·'));
  folder.item.splice(after + 1, 0, item);
}

const container = await buildContainer();
const users = {
  nasabah: new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
  staff: new User({ appUsersId: 2, role: 'STAFF', isActive: true }),
};
container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
container.repositories.users.findById = async (id) => users[id] ?? null;

const configured = new FirebaseSessionService({ signer: { sign: () => 'contoh.custom.token' }, uidPrefix: 'prod' });
const offline = new FirebaseSessionService({ signer: null, uidPrefix: null });
const service = container.services.firebaseSessionService;

const server = createApp(container).listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;

const PLAN = [
  ['200 · Token untuk akun yang login', { token: 'nasabah' }],
  ['401 · Tanpa token', {}],
  ['403 · Token STAFF', { token: 'staff', variable: 'staffToken' }],
  ['503 · Firebase belum dikonfigurasi', { token: 'nasabah', offline: true }],
];

const own = new Set(PLAN.map(([name]) => name));
item.response = item.response.filter((r) => !own.has(r.name));
const hasLive = item.response.some((r) => r.code === 200);

for (const [name, input] of PLAN) {
  const impl = input.offline ? offline : configured;
  service.createCustomToken = impl.createCustomToken.bind(impl);
  const res = await fetch(`${base}/firebase/token`, {
    method: 'POST',
    headers: input.token ? { authorization: `Bearer ${input.token}` } : {},
  });
  const json = await res.json();
  if (json.error?.traceId) json.error.traceId = '<traceId>';
  if (!name.startsWith(String(res.status))) throw new Error(`${name}: server menjawab ${res.status} ${JSON.stringify(json)}`);
  console.log(res.status, '|', name);
  if (res.ok && hasLive) continue;

  const originalRequest = JSON.parse(JSON.stringify(item.request));
  delete originalRequest.description;
  if (!input.token) originalRequest.auth = { type: 'noauth' };
  if (input.variable) originalRequest.auth = bearer(input.variable);
  item.response.push({
    name, originalRequest, status: res.statusText, code: res.status,
    _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }], cookie: [],
    body: JSON.stringify(json, null, 2),
  });
}
server.close();
fs.writeFileSync(file, JSON.stringify(collection, null, 2) + '\n');
process.exit(0);
