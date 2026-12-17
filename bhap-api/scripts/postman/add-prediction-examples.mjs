// Menambah contoh respons skenario lain untuk request I6 (prediksi pengajuan).
// Isi body dihasilkan oleh ScoringService.predictApplication yang sama dengan
// server (repository diganti data tetap), jadi bentuk dan teksnya identik.
// Contoh sukses pertama (hasil run asli) tetap dipertahankan.
// Jalankan dari folder bhap-api (membaca .env, tidak membuka koneksi database):
//   node scripts/postman/add-prediction-examples.mjs <collection.json> .
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [file, apiDir] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(path.join(apiDir, p)).href);
const { default: ScoringService } = await load('src/services/scoringService.js');
const { default: Application } = await load('src/models/Application.js');
const { staticParameters } = await load('src/services/simulationParameterService.js');
const annuity = await load('src/rules/annuity.js');

const c = JSON.parse(fs.readFileSync(file, 'utf8'));
const all = [];
(function walk(items) { for (const i of items) (i.item ? walk(i.item) : all.push(i)); })(c.item);
const find = (name) => {
  const it = all.find((i) => i.name === name);
  if (!it) throw new Error('request tidak ada: ' + name);
  return it;
};

const nasabahItem = find('I6 · Prediksi & ringkasan pengajuan (nasabah)');
const staffItem = find('I6 · Prediksi & ringkasan pengajuan (staff)');
const base = JSON.parse(find('I3 · Detail pengajuan').response[0].body).data.application;

const owner = { appUsersId: base.appUsersId, role: 'NASABAH', canSeeAllApplications: () => false };
const staff = { appUsersId: 2, role: 'STAFF', canSeeAllApplications: () => true };

function withInstallment(app) {
  const { monthlyInstallment, loanAmount } = annuity.simulate({
    propertyPrice: Number(app.propertyPriceSnapshot),
    dpPercentage: Number(app.dpPercentage),
    tenorMonths: Number(app.tenorMonths),
    annualRatePercent: Number(app.interestRateSnapshot),
  });
  return { ...app, monthlyInstallment, loanAmount };
}

async function predict({ patch = {}, actor = owner, score = null, stats = {}, visible = true }) {
  const app = withInstallment({ ...base, ...patch });
  const service = new ScoringService({
    applications: { findById: async () => (app.monthlyIncome === undefined ? null : new Application(app)) },
    scores: { findLatestByApplication: async () => score, decisionStatsByTier: async () => stats },
    parameters: staticParameters(),
    ruleVersion: 'v1.0',
    creditInsightService: null,
  });
  try {
    const data = await service.predictApplication({
      actor: visible ? actor : { appUsersId: -1, role: 'NASABAH', canSeeAllApplications: () => false },
      applicationsId: app.applicationsId,
    });
    return { code: 200, body: { data } };
  } catch (error) {
    const status = { NOT_FOUND: 404, BUSINESS_RULE_VIOLATED: 422 }[error.code];
    if (!status) throw error;
    const err = { code: error.code, message: error.message };
    if (error.details !== undefined) err.details = error.details;
    return { code: status, body: { error: { ...err, traceId: '<traceId>' } } };
  }
}

const STATUS_TEXT = { 200: 'OK', 404: 'Not Found', 422: 'Unprocessable Entity' };
function example(item, name, { code, body }) {
  const originalRequest = JSON.parse(JSON.stringify(item.response[0].originalRequest));
  // Contoh tambahan memakai narrative=false (tanpa AI), kecuali contoh pertama.
  originalRequest.url.raw = originalRequest.url.raw.replace('narrative=true', 'narrative=false');
  originalRequest.url.query = (originalRequest.url.query ?? []).map((q) => (q.key === 'narrative' ? { ...q, value: 'false' } : q));
  return {
    name,
    originalRequest,
    status: STATUS_TEXT[code],
    code,
    _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }],
    cookie: [],
    body: JSON.stringify(body, null, 2),
  };
}

const keepFirst = (item) => {
  item.response = item.response.slice(0, 1);
  if (!/narasi/.test(item.response[0].name)) item.response[0].name += ' · dengan narasi AI';
};
keepFirst(nasabahItem);
keepFirst(staffItem);

const officialHigh = {
  scoresId: 900, applicationsId: base.applicationsId, score: 52, riskTier: 'HIGH', ruleVersion: 'v1.0',
  calculatedAt: '2026-12-16T12:40:00.000Z',
  breakdown: { dsr: 0, dsrRatio: 47, employment: 20, dp: 10, tenure: 15, age: 10, dsrLimitPercent: 40, overDsrLimit: true },
};

const nasabahCases = [
  ['200 · LOW → Berpeluang besar disetujui (tanpa narasi)', {}],
  ['200 · LOW + riwayat cukup (approvalRatePercent terisi)', { stats: { LOW: { approved: 22, rejected: 2 } } }],
  ['200 · MEDIUM → Perlu pertimbangan petugas', {
    patch: { employmentStatus: 'WIRASWASTA', employmentDurationMonths: 12 },
    stats: { MEDIUM: { approved: 9, rejected: 5 } },
  }],
  ['200 · HIGH (DSR di atas batas) → Berpeluang kecil disetujui', { patch: { monthlyIncome: 10_000_000 } }],
  ['200 · Sudah diputuskan (REJECTED)', {
    patch: { status: 'REJECTED', monthlyIncome: 10_000_000, decidedAt: '2026-12-16T13:00:00.000Z' },
    score: officialHigh,
  }],
  ['404 NOT_FOUND (pengajuan milik nasabah lain)', { visible: false }],
  ['422 BUSINESS_RULE_VIOLATED (data pengajuan lama tidak lengkap)', { patch: { monthlyIncome: null } }],
];
for (const [name, input] of nasabahCases) nasabahItem.response.push(example(nasabahItem, name, await predict(input)));

staffItem.response.push(
  example(staffItem, '200 · HIGH dengan skor resmi (tampilan staff)', await predict({
    actor: staff, patch: { status: 'UNDER_REVIEW', monthlyIncome: 10_000_000 }, score: officialHigh,
  })),
);

fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
for (const item of [nasabahItem, staffItem]) {
  console.log(item.name);
  for (const r of item.response) {
    const b = JSON.parse(r.body);
    console.log('  ', r.code, r.name, '|', b.data?.prediction?.outcome ?? b.error?.code, '|', b.data?.prediction?.summary ?? b.error?.message);
  }
}
