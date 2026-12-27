// Contoh respons error (dan sukses yang tidak bisa dimunculkan run biasa) untuk
// L1 rekomendasi analis, L3 pemutus, dan AK1-AK4 akad & SPK.
//
// Dihasilkan dari aplikasi Express yang sama dengan server (route, auth,
// validasi zod, errorHandler) dan DecisionService / AkadService ASLI; hanya
// repository, penyimpanan berkas, dan pembuat PDF diganti data di memori, dan
// jam dibekukan supaya hasilnya tetap. Tidak membuka koneksi database.
//
// Contoh error lama di request yang disentuh (selain hasil run asli bernama
// "<kode> <status>") dibuang dulu, jadi script ini aman dijalankan berulang.
//   node scripts/postman/add-approver-akad-examples.mjs <collection.json> .
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

process.env.LOKI_HOST = '';
process.env.LOG_LEVEL = 'fatal';

const [file, apiDir] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(path.join(apiDir, p)).href);
const { createApp } = await load('src/app.js');
const { buildContainer } = await load('src/container.js');
const { default: User } = await load('src/models/User.js');
const { default: Application } = await load('src/models/Application.js');
const { default: DecisionService } = await load('src/services/decisionService.js');
const { default: AkadService } = await load('src/services/akadService.js');

const collection = JSON.parse(fs.readFileSync(file, 'utf8'));
const all = [];
(function walk(items) { for (const i of items) (i.item ? walk(i.item) : all.push(i)); })(collection.item);
const find = (name) => all.find((i) => i.name === name) ?? (() => { throw new Error('request tidak ada: ' + name); })();

// Selasa 22 Desember 2026, 10.00 WIB.
const NOW = Date.parse('2026-12-22T10:00:00+07:00');
const AKAD_AT = '2026-12-28T10:00:00+07:00'; // Senin, H+6
const APP_ID = 184;
const unitOfWork = { run: (work) => work({}) };

const container = await buildContainer();
const users = {
  staff: new User({ appUsersId: 2, name: 'SIM Hendra Wijaya', role: 'STAFF', branchesId: 1, isActive: true }),
  approver: new User({ appUsersId: 511, name: 'SIM Ratna Kusuma', role: 'APPROVER', branchesId: 1, isActive: true }),
  adk: new User({ appUsersId: 512, name: 'SIM Sinta Maharani', role: 'CREDIT_ADMIN', branchesId: 1, isActive: true }),
  admin: new User({ appUsersId: 1, name: 'Admin', role: 'ADMIN', isActive: true }),
  nasabah: new User({ appUsersId: 7, name: 'Nasabah', role: 'NASABAH', isActive: true }),
  stranger: new User({ appUsersId: 8, name: 'Nasabah lain', role: 'NASABAH', isActive: true }),
};
container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
container.repositories.users.findById = async (id) => users[id] ?? null;

// ------------------------------------------------------------ data tiruan
function application({ status, branchesId = 1 }) {
  return new Application({
    applicationsId: APP_ID, applicationNumber: 'KPR-2026-00184', appUsersId: 7, propertiesId: 247, branchesId, status,
    loanAmount: 400_000_000, monthlyInstallment: 3_200_000, tenorMonths: 240, dpPercentage: 20,
    interestRateSnapshot: 7.5, propertyPriceSnapshot: 500_000_000, monthlyIncome: 20_000_000,
    decidedAt: status === 'APPROVED' || status === 'AKAD_SCHEDULED' ? '2026-12-21T03:00:00.000Z' : null,
  });
}

function decisionService({ status = 'UNDER_REVIEW', branchesId = 1, riskTier = 'LOW', recommendedBy = 2, unitsRemaining = 3, moved = 1 } = {}) {
  let current = status;
  return new DecisionService({
    unitOfWork,
    applications: {
      findById: async () => application({ status: current, branchesId }),
      transitionStatus: async (id, from, to) => { if (moved) current = to; return moved; },
    },
    scores: { findLatestByApplication: async () => ({ riskTier }) },
    approvals: {
      create: async () => {},
      findLatestRecommendation: async () => (recommendedBy ? { reviewerId: recommendedBy, action: 'APPROVE' } : null),
    },
    statusHistory: { create: async () => {} },
    revisionRequests: { createMany: async () => {}, closeOpen: async () => {} },
    properties: {
      lockQuota: async () => ({ status: 'AVAILABLE', unitQuota: 10, approvedCount: 10 - unitsRemaining, unitsRemaining }),
      setStatus: async () => {},
    },
    auditLogs: { createMany: async () => {} },
    parameters: { get: async () => ({ dsrLimitPercent: 35, dpMaxPercent: 90 }) },
  });
}

const BRANCH = { branchesId: 1, name: 'KC Bekasi (dummy)', address: 'Jl. Ahmad Yani No. 1, Bekasi Selatan', city: 'Bekasi', latitude: -6.2486, longitude: 106.9919 };

function akadService({ status = 'APPROVED', branchesId = 1, scheduled = false, letter = scheduled, branchActive = true, now = NOW } = {}) {
  let current = status;
  const schedules = scheduled
    ? [{ akadSchedulesId: 1, scheduledAt: new Date(AKAD_AT), branch: BRANCH, notaryName: 'Notaris Hadi Prasetyo, S.H., M.Kn.',
      notes: 'Bawa KTP, KK, dan buku nikah asli. Datang 15 menit lebih awal.', status: 'ACTIVE',
      createdAt: new Date('2026-12-22T03:00:00.000Z'), reason: null, createdByName: 'SIM Sinta Maharani' }]
    : [];
  const letters = letter ? [{ letterNumber: 'SPK-2026-00184', version: 1, storagePath: 'spk.pdf', generatedAt: new Date('2026-12-22T03:00:00.000Z') }] : [];
  return new AkadService({
    unitOfWork,
    now: () => now,
    numberPrefix: 'KPR',
    applications: {
      findById: async () => application({ status: current, branchesId }),
      findDetailById: async () => ({ applicant: { name: 'Nasabah', email: 'nasabah@example.com' }, property: { name: 'Griya Asri' } }),
      transitionStatus: async (id, from, to) => { current = to; return 1; },
    },
    akadSchedules: {
      listByApplication: async () => [...schedules].reverse(),
      create: async () => 2,
      closeActive: async (id, to) => { const row = schedules.find((s) => s.akadSchedulesId === id); row.status = to; return 1; },
    },
    creditLetters: { findLatest: async () => letters.at(-1) ?? null, create: async () => {} },
    branches: { findById: async (id) => ({ ...BRANCH, branchesId: id, isActive: branchActive }) },
    approvals: { listByApplication: async () => [] },
    properties: { findById: async () => ({ name: 'Griya Asri', address: 'Jl. Asri 5' }) },
    identities: { findByUserId: async () => null },
    statusHistory: { create: async () => {} },
    letterRenderer: { render: async () => Buffer.from('%PDF-') },
    fileStorage: { save: async () => ({ storageKey: 'spk.pdf' }), remove: async () => {}, readStream: async () => Readable.from([]) },
  });
}

const { decisionService: liveDecision, akadService: liveAkad } = container.services;
let scenario = {};
liveDecision.decideApplication = (args) => decisionService(scenario).decideApplication(args);
liveDecision.decideAsApprover = (args) => decisionService(scenario).decideAsApprover(args);
for (const method of ['scheduleAkad', 'rescheduleAkad', 'completeAkad', 'getAkad', 'downloadCreditLetter']) {
  liveAkad[method] = (args) => akadService(scenario)[method](args);
}

// ------------------------------------------------------------ rencana
const R1 = { scheduledAt: AKAD_AT, branchesId: 1, notaryName: 'Notaris Hadi Prasetyo, S.H., M.Kn.', notes: 'Bawa KTP, KK, dan buku nikah asli. Datang 15 menit lebih awal.' };
const RESCHEDULE = { action: 'RESCHEDULE', ...R1, scheduledAt: '2026-12-29T13:00:00+07:00', reason: 'Nasabah berhalangan, minta mundur satu hari.' };
const L1 = 'L1 · Analis: rekomendasikan ke pemutus';
const L3A = 'L3 · Pemutus: setujui';
const L3R = 'L3 · Pemutus: kembalikan ke analis';
const AK1 = 'AK1 · Jadwalkan akad (R1)';
const AK2R = 'AK2 · Ubah jadwal akad (R2 RESCHEDULE)';
const AK2C = 'AK2 · Tandai akad selesai (R2 COMPLETE)';
const AK3 = 'AK3 · Lihat jadwal akad (nasabah)';
const AK4 = 'AK4 · Unduh SPK (R4)';
const at = (wib) => ({ ...R1, scheduledAt: wib });

const PLAN = [
  [L1, '400 VALIDATION_FAILED (tanpa catatan rekomendasi)', { token: 'staff', body: { action: 'APPROVE' } }],
  [L1, '409 INVALID_STATE_TRANSITION (sudah di pemutus)', { token: 'staff', body: { action: 'APPROVE', notes: 'Dokumen lengkap, DSR aman.' }, scenario: { status: 'PENDING_APPROVAL' } }],
  [L1, '404 NOT_FOUND (pengajuan cabang lain)', { token: 'staff', body: { action: 'APPROVE', notes: 'Dokumen lengkap, DSR aman.' }, scenario: { branchesId: 2 } }],
  [L1, '403 ROLE_FORBIDDEN (bukan analis)', { token: 'approver', body: { action: 'APPROVE', notes: 'Dokumen lengkap, DSR aman.' } }],

  [L3A, '403 SAME_REVIEWER (pemutus = analis pemberi rekomendasi)', { token: 'approver', body: { action: 'APPROVE' }, scenario: { status: 'PENDING_APPROVAL', recommendedBy: 511 } }],
  [L3A, '409 INVALID_STATE_TRANSITION (tidak menunggu pemutus)', { token: 'approver', body: { action: 'APPROVE' }, scenario: { status: 'APPROVED' } }],
  [L3A, '409 INVALID_STATE_TRANSITION (sudah diputus pemutus lain)', { token: 'approver', body: { action: 'APPROVE' }, scenario: { status: 'PENDING_APPROVAL', moved: 0 } }],
  [L3A, '400 VALIDATION_FAILED (risiko HIGH tanpa catatan)', { token: 'approver', body: { action: 'APPROVE' }, scenario: { status: 'PENDING_APPROVAL', riskTier: 'HIGH' } }],
  [L3A, '422 UNIT_QUOTA_EXHAUSTED (unit habis saat disetujui)', { token: 'approver', body: { action: 'APPROVE' }, scenario: { status: 'PENDING_APPROVAL', unitsRemaining: 0 } }],
  [L3A, '403 ROLE_FORBIDDEN (bukan pemutus)', { token: 'staff', body: { action: 'APPROVE' } }],
  [L3R, '400 VALIDATION_FAILED (catatan kurang dari 10 karakter)', { token: 'approver', body: { action: 'REQUEST_REVISION', notes: 'cek lagi' } }],
  [L3R, '400 VALIDATION_FAILED (tolak tanpa alasan)', { token: 'approver', body: { action: 'REJECT' } }],

  [AK1, '400 VALIDATION_FAILED (kurang dari H+3)', { token: 'adk', body: at('2026-12-24T10:00:00+07:00') }],
  [AK1, '400 VALIDATION_FAILED (lewat H+30)', { token: 'adk', body: at('2027-01-22T10:00:00+07:00') }],
  [AK1, '400 VALIDATION_FAILED (Sabtu/Minggu)', { token: 'adk', body: at('2026-12-26T10:00:00+07:00') }],
  [AK1, '400 VALIDATION_FAILED (di luar 08.00–15.00 WIB)', { token: 'adk', body: at('2026-12-28T07:59:00+07:00') }],
  [AK1, '400 VALIDATION_FAILED (tanpa zona waktu)', { token: 'adk', body: at('2026-12-28T10:00:00') }],
  [AK1, '400 VALIDATION_FAILED (cabang tidak aktif)', { token: 'adk', body: R1, scenario: { branchActive: false } }],
  [AK1, '409 INVALID_STATE_TRANSITION (bukan APPROVED)', { token: 'adk', body: R1, scenario: { status: 'AKAD_SCHEDULED', scheduled: true } }],
  [AK1, '404 NOT_FOUND (pengajuan cabang lain)', { token: 'adk', body: R1, scenario: { branchesId: 2 } }],
  [AK1, '403 ROLE_FORBIDDEN (bukan Administrasi Kredit)', { token: 'staff', body: R1 }],

  [AK2R, '409 INVALID_STATE_TRANSITION (belum dijadwalkan)', { token: 'adk', body: RESCHEDULE, scenario: { status: 'APPROVED' } }],
  [AK2R, '400 VALIDATION_FAILED (tanpa alasan)', { token: 'adk', body: { ...RESCHEDULE, reason: undefined } }],
  [AK2C, '200 OK (pada tanggal akad)', { token: 'adk', body: { action: 'COMPLETE' }, scenario: { status: 'AKAD_SCHEDULED', scheduled: true, now: Date.parse('2026-12-28T11:00:00+07:00') } }],
  [AK2C, '422 BUSINESS_RULE_VIOLATED (belum tanggal akad)', { token: 'adk', body: { action: 'COMPLETE' }, scenario: { status: 'AKAD_SCHEDULED', scheduled: true } }],

  [AK3, '404 NOT_FOUND (pengajuan nasabah lain)', { token: 'stranger', scenario: { status: 'AKAD_SCHEDULED', scheduled: true } }],
  [AK4, '404 NOT_FOUND (SPK belum terbit)', { token: 'nasabah', scenario: { status: 'APPROVED' } }],
  [AK4, '403 ROLE_FORBIDDEN (ADMIN)', { token: 'admin', scenario: { status: 'AKAD_SCHEDULED', scheduled: true } }],
];

const TOKEN_VAR = {
  staff: 'staffToken', approver: 'approverToken', adk: 'creditAdminToken', admin: 'adminToken',
  nasabah: 'applicantToken', stranger: 'nasabahToken',
};

const server = createApp(container).listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const pathOf = (item) => item.request.url.raw.replace('{{baseUrl}}', '').replace('{{applicationId}}', APP_ID);

// Hasil run asli bernama "<kode> <status HTTP>" (mis. "201 Created"); selain itu milik script ini.
const isLive = (r) => /^\d{3} [A-Z][A-Za-z ]+$/.test(r.name);
const own = new Set(PLAN.map(([, name]) => name));
const cleaned = new Set();

for (const [name, exampleName, input] of PLAN) {
  const item = find(name);
  if (!cleaned.has(item)) {
    item.response = (item.response ?? []).filter((r) => !own.has(r.name) && (r.code < 400 ? true : isLive(r)));
    cleaned.add(item);
  }
  scenario = input.scenario ?? {};
  const res = await fetch(base + pathOf(item), {
    method: item.request.method,
    headers: { authorization: `Bearer ${input.token}`, ...(input.body && { 'content-type': 'application/json' }) },
    ...(input.body && { body: JSON.stringify(input.body) }),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (json?.error?.traceId) json.error.traceId = '<traceId>';
  if (!exampleName.startsWith(String(res.status))) {
    throw new Error(`${name} | ${exampleName}: server menjawab ${res.status} ${text}`);
  }
  console.log(res.status, name, '|', exampleName);
  // Hasil run asli dengan kode HTTP dan kode error yang sama sudah cukup (mis. 422 AK2 COMPLETE).
  const errorCode = (body) => { try { return JSON.parse(body).error?.code; } catch { return undefined; } };
  if (item.response.some((r) => isLive(r) && r.code === res.status && errorCode(r.body) === json?.error?.code)) continue;

  const originalRequest = JSON.parse(JSON.stringify(item.request));
  delete originalRequest.description;
  if (input.body) originalRequest.body = { mode: 'raw', raw: JSON.stringify(input.body, null, 2), options: { raw: { language: 'json' } } };
  originalRequest.auth = { type: 'bearer', bearer: [{ key: 'token', value: `{{${TOKEN_VAR[input.token]}}}`, type: 'string' }] };
  item.response.push({
    name: exampleName, originalRequest, status: res.statusText, code: res.status,
    _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }], cookie: [],
    body: json ? JSON.stringify(json, null, 2) : '',
  });
}
server.close();
fs.writeFileSync(file, JSON.stringify(collection, null, 2) + '\n');
console.log(`selesai: ${PLAN.length} contoh`);
process.exit(0);
