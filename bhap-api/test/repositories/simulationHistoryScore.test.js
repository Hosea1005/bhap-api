import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import { initTestDatabase, stubModel, stubQuery, args, TX } from '../helpers/db.js';
import { Application, InboxNotification, Score, Simulation, StatusHistory } from '../../src/database/models/index.js';
import SimulationRepository from '../../src/repositories/simulationRepository.js';
import StatusHistoryRepository, { formatTanggal } from '../../src/repositories/statusHistoryRepository.js';
import ScoreRepository from '../../src/repositories/scoreRepository.js';
import pii from '../../src/database/pii.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

// ---- SimulationRepository -----------------------------------------------------------

const simulations = new SimulationRepository();

test('simulasi: penghasilan dan cicilan lain terenkripsi di DB, terbaca sebagai angka', async () => {
  const { create } = stubModel(Simulation, {
    create: { simulationsId: 5 },
    findByPk: { simulationsId: 5, monthlyIncome: pii().encrypt(15000000), existingInstallment: null },
  });
  const sim = await simulations.create({ ratesId: 1, simulationType: 'INSTALLMENT', interestRateSnapshot: 7.5, monthlyIncome: 15000000 }, TX);
  assert.equal(sim.monthlyIncome, 15000000);
  assert.equal(sim.existingInstallment, null);
  assert.equal('propertyName' in sim, false);

  const [values, options] = args(create);
  assert.notEqual(values.monthlyIncome, 15000000);
  assert.equal(pii().decryptNumber(values.monthlyIncome), 15000000);
  assert.equal(values.existingInstallment, null);
  assert.equal(values.appUsersId, null);
  assert.equal(options.transaction, TX.transaction);

  await simulations.create({ appUsersId: 7, propertiesId: 3, ratesId: 1, simulationType: 'AFFORDABILITY', propertyPrice: 1, dpPercentage: 10,
    interestRateSnapshot: 7, tenorMonths: 240, existingInstallment: 500000, monthlyInstallment: 2, maxAffordablePrice: 3 });
  assert.equal(args(create, 1)[0].tenorMonths, 240);

  mock.restoreAll();
  stubModel(Simulation, { findByPk: null });
  assert.equal(await simulations.findById(404), null);
});

test('simulasi: daftar milik pengguna dengan filter tipe/properti terkait', async () => {
  const { count, findAll } = stubModel(Simulation, { count: 2, findAll: [
    { simulationsId: 5, property: { name: 'Griya Asri' } },
    { simulationsId: 6, property: null },
  ] });
  const page = await simulations.listByUser(7, { simulationType: 'INSTALLMENT', relatedPropertiesId: 3 }, { page: 1, pageSize: 10 });
  assert.equal(page.total, 2);
  assert.equal(page.items[0].propertyName, 'Griya Asri');
  assert.equal(page.items[1].propertyName, null);
  const where = args(count)[0].where;
  assert.equal(where.simulationType, 'INSTALLMENT');
  assert.deepEqual(where[Op.or], [{ propertiesId: 3 }, { propertiesId: null }]);
  assert.equal(args(findAll)[0].attributes.includes('appUsersId'), false);

  await simulations.listByUser(7, {}, { page: 1, pageSize: 10 });
  assert.deepEqual(args(count, 1)[0].where, { appUsersId: 7 });
});

test('simulasi: hapus hanya milik sendiri', async () => {
  const { destroy } = stubModel(Simulation, { destroy: 1 });
  assert.equal(await simulations.remove(5, 7, TX), 1);
  assert.deepEqual(args(destroy)[0].where, { simulationsId: 5, appUsersId: 7 });
});

// ---- StatusHistoryRepository --------------------------------------------------------

function historyRepo() {
  const outbox = { addApplicationStatusChanged: mock.fn(async () => {}) };
  return { outbox, repo: new StatusHistoryRepository({ outbox }) };
}

const app12 = { applicationsId: 12, appUsersId: 7, applicationNumber: 'KPR-2026-0012', revisionDueDate: new Date('2027-01-05T00:00:00Z') };

test('formatTanggal: kosong jadi "-", Date dan string diformat UTC', () => {
  assert.equal(formatTanggal(null), '-');
  assert.equal(formatTanggal(new Date('2027-01-05T00:00:00Z')), '5 Januari 2027');
  assert.equal(formatTanggal('2026-12-31T00:00:00Z'), '31 Desember 2026');
});

test('riwayat status: perubahan status ke nasabah -> outbox + kotak masuk', async () => {
  const { repo, outbox } = historyRepo();
  const { create: historyCreate } = stubModel(StatusHistory, { create: {} });
  stubModel(Application, { findByPk: app12 });
  const { create: inboxCreate } = stubModel(InboxNotification, { create: {} });

  await repo.create({ applicationsId: 12, fromStatus: 'UNDER_REVIEW', toStatus: 'DOCUMENT_REVISION', changedBy: 2,
    notes: 'n'.repeat(600), actorRole: 'STAFF' }, TX);

  const [history, options] = args(historyCreate);
  assert.equal(history.notes.length, 500);
  assert.equal(history.event, null);
  assert.equal(options.transaction, TX.transaction);
  assert.deepEqual(args(outbox.addApplicationStatusChanged)[0], { applicationsId: 12, fromStatus: 'UNDER_REVIEW', toStatus: 'DOCUMENT_REVISION', akad: undefined });
  const [inbox] = args(inboxCreate);
  assert.equal(inbox.appUsersId, 7);
  assert.equal(inbox.type, 'REVISION_REQUESTED');
  assert.equal(inbox.body, 'Petugas meminta perbaikan dokumen untuk KPR-2026-0012. Kirim perbaikan paling lambat 5 Januari 2027.');
});

test('riwayat status: jadwal akad dan ubah jadwal mengisi waktu WIB serta cabang', async () => {
  const { repo } = historyRepo();
  stubModel(StatusHistory, { create: {} });
  stubModel(Application, { findByPk: app12 });
  const { create } = stubModel(InboxNotification, { create: {} });
  const akad = { scheduledAt: '2027-01-04T02:00:00Z', branchName: 'KC Bekasi' };

  await repo.create({ applicationsId: 12, fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED', akad });
  assert.match(args(create)[0].body, /dijadwalkan Senin, 4 Januari 2027 pukul 09\.00 WIB di KC Bekasi/);

  await repo.create({ applicationsId: 12, fromStatus: 'AKAD_SCHEDULED', toStatus: 'AKAD_SCHEDULED', event: 'AKAD_RESCHEDULED', akad: { scheduledAt: null } });
  assert.equal(args(create, 1)[0].type, 'AKAD_RESCHEDULED');
  assert.match(args(create, 1)[0].body, /diubah menjadi - di cabang/);
});

test('riwayat status: event timeline, notify=false, transisi internal, status tanpa salinan, pengajuan hilang', async () => {
  const { repo, outbox } = historyRepo();
  const { create: historyCreate } = stubModel(StatusHistory, { create: {} });
  const { findByPk } = stubModel(Application, { findByPk: null });
  const { create: inboxCreate } = stubModel(InboxNotification, { create: {} });

  await repo.create({ applicationsId: 12, toStatus: 'DOCUMENT_VERIFICATION', event: 'DOCUMENT_UPLOADED', docType: 'KTP' });
  await repo.create({ applicationsId: 12, toStatus: 'SUBMITTED', notify: false });
  await repo.create({ applicationsId: 12, fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL' });
  assert.equal(outbox.addApplicationStatusChanged.mock.callCount(), 0);
  assert.equal(args(historyCreate)[0].docType, 'KTP');
  assert.equal(args(historyCreate, 1)[0].fromStatus, null);

  await repo.create({ applicationsId: 12, fromStatus: 'X', toStatus: 'STATUS_TANPA_SALINAN' });
  assert.equal(findByPk.mock.callCount(), 0);
  await repo.create({ applicationsId: 12, fromStatus: 'DRAFT', toStatus: 'SUBMITTED' });
  assert.equal(findByPk.mock.callCount(), 1);
  assert.equal(inboxCreate.mock.callCount(), 0);
  assert.equal(outbox.addApplicationStatusChanged.mock.callCount(), 2);
});

test('riwayat status: timeline dengan nama pelaku didekripsi; peran fallback', async () => {
  const { repo } = historyRepo();
  const at = new Date('2026-12-29T00:00:00Z');
  const { findAll } = stubModel(StatusHistory, { findAll: [
    { fromStatus: null, toStatus: 'SUBMITTED', changedAt: at, actorRole: null, notes: null, event: null, docType: null, actor: { name: pii().encrypt('Andi'), role: 'NASABAH' } },
    { fromStatus: 'SUBMITTED', toStatus: 'X', changedAt: at, actorRole: 'STAFF', notes: 'ok', event: 'E', docType: 'KTP', actor: null },
    { toStatus: 'Y', changedAt: at, actor: { name: null, role: null } },
  ] });
  const [first, second, third] = await repo.listByApplication(12);
  assert.deepEqual(first, { fromStatus: null, toStatus: 'SUBMITTED', changedAt: at.toISOString(), changedByName: 'Andi', actorRole: 'NASABAH', notes: null, event: null, docType: null });
  assert.equal(second.actorRole, 'STAFF');
  assert.equal(second.changedByName, null);
  assert.equal(third.actorRole, 'SYSTEM');
  assert.deepEqual(args(findAll)[0].where, { applicationsId: 12 });
});

// ---- ScoreRepository ----------------------------------------------------------------

const scores = new ScoreRepository();
const scoreRow = { scoresId: 1, applicationsId: 12, score: 720, riskTier: 'LOW', breakdownJson: '{"dsr":30}', ruleVersion: 'v2', calculatedAt: new Date() };

test('skor: create menyimpan breakdown JSON; findById/findLatest mengurai kembali', async () => {
  const { create, findOne } = stubModel(Score, { create: { scoresId: 1 }, findByPk: scoreRow, findOne: { ...scoreRow, breakdownJson: null } });
  const score = await scores.create({ applicationsId: 12, score: 720, riskTier: 'LOW', breakdown: { dsr: 30 }, ruleVersion: 'v2' }, TX);
  assert.deepEqual(score.breakdown, { dsr: 30 });
  assert.equal(args(create)[0].breakdownJson, '{"dsr":30}');
  assert.equal(args(create)[1].transaction, TX.transaction);

  assert.deepEqual((await scores.findLatestByApplication(12)).breakdown, {});
  assert.deepEqual(args(findOne)[0].where, { applicationsId: 12 });

  mock.restoreAll();
  stubModel(Score, { findByPk: null, findOne: null });
  assert.equal(await scores.findById(404), null);
  assert.equal(await scores.findLatestByApplication(404), null);
});

test('skor: statistik keputusan per tier (data uji dikecualikan)', async () => {
  const query = stubQuery([
    { RISK_TIER: 'LOW', APPROVED: '8', REJECTED: '1' },
    { RISK_TIER: 'HIGH', APPROVED: null, REJECTED: null },
  ]);
  assert.deepEqual(await scores.decisionStatsByTier(), { LOW: { approved: 8, rejected: 1 }, HIGH: { approved: 0, rejected: 0 } });
  assert.match(args(query)[0], /NOT LIKE 'UJI-%'/);

  mock.restoreAll();
  stubQuery(null);
  assert.deepEqual(await scores.decisionStatsByTier(), {});
});
