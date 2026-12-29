import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { initTestDatabase, stubQuery, args } from '../helpers/db.js';
import DashboardRepository from '../../src/repositories/dashboardRepository.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

const repo = new DashboardRepository();

test('summary: rentang tanggal dan cabang masuk bind; angka dari Oracle jadi Number', async () => {
  const query = stubQuery([{
    TOTAL_APPLICATIONS: '10', SUBMITTED: 1, DOCUMENT_VERIFICATION: 2, DOCUMENT_REVISION: 0, CREDIT_SCORING: 0,
    UNDER_REVIEW: 3, PENDING_APPROVAL: 1, RETURNED_BY_APPROVER: 1, APPROVED: 2, AKAD_SCHEDULED: 1, COMPLETED: 1,
    REJECTED: 1, APPROVAL_RATE: '66.7', AVG_PROCESSING_DAYS: 4.5, TOTAL_APPROVED_LOAN: '900000000',
  }]);
  const summary = await repo.summary({ from: '2026-12-01', to: '2026-12-31', branchesId: 3 });

  assert.equal(summary.totalApplications, 10);
  assert.equal(summary.approvalRate, 66.7);
  assert.equal(summary.avgProcessingDays, 4.5);
  assert.equal(summary.totalApprovedLoan, 900_000_000);
  const [sql, options] = args(query);
  assert.match(sql, /a\.submitted_at >= TO_TIMESTAMP\(:fromDate/);
  assert.match(sql, /a\.branches_id = :branchesId/);
  assert.deepEqual(options.bind, { fromDate: '2026-12-01', toDate: '2026-12-31', branchesId: 3 });
  assert.equal(options.transaction, null);
});

test('summary tanpa filter dan tanpa baris: semua nol, rasio null', async () => {
  const query = stubQuery([]);
  const summary = await repo.summary();
  assert.equal(summary.totalApplications, 0);
  assert.equal(summary.approvalRate, null);
  assert.equal(summary.avgProcessingDays, null);
  assert.deepEqual(args(query)[1].bind, {});
  assert.doesNotMatch(args(query)[0], /:branchesId/);
});

test('cabang null (petugas tanpa cabang) tidak melihat data apa pun', async () => {
  const query = stubQuery([]);
  await repo.summary({ branchesId: null });
  assert.match(args(query)[0], /1 = 0/);
  await repo.byCity({ branchesId: null });
  assert.match(args(query, 1)[0], /AND 1 = 0/);
});

test('byCity: per kota, dengan atau tanpa filter cabang', async () => {
  const query = stubQuery([{ CITY: 'Bekasi', TOTAL_APPLICATIONS: '4', ACTIVE_APPLICATIONS: 2, APPROVED: 1, REJECTED: 1, TOTAL_APPROVED_LOAN: null }]);
  assert.deepEqual(await repo.byCity({ branchesId: 3 }), [
    { city: 'Bekasi', totalApplications: 4, activeApplications: 2, approved: 1, rejected: 1, totalApprovedLoan: 0 },
  ]);
  assert.match(args(query)[0], /AND a\.branches_id = :branchesId/);
  await repo.byCity();
  assert.doesNotMatch(args(query, 1)[0], /:branchesId/);
});

test('byBranch: per cabang termasuk staf aktif', async () => {
  const query = stubQuery([{ BRANCHES_ID: 3, BRANCH_NAME: 'KC Bekasi', CITY: 'Bekasi', ACTIVE_STAFF: '2',
    TOTAL_APPLICATIONS: 0, ACTIVE_APPLICATIONS: 0, APPROVED: 0, REJECTED: 0, TOTAL_APPROVED_LOAN: 0 }]);
  const [branch] = await repo.byBranch({ branchesId: 3 });
  assert.equal(branch.branchName, 'KC Bekasi');
  assert.equal(branch.activeStaff, 2);
  assert.match(args(query)[0], /WHERE b\.branches_id = :branchesId/);
  await repo.byBranch();
  assert.doesNotMatch(args(query, 1)[0], /WHERE b\.branches_id/);
});

test('attentionCounts: kunci HURUF BESAR untuk kartu perhatian admin', async () => {
  stubQuery([{ PROPERTY_NO_PHOTO: '2', PROPERTY_DRAFT: 1, NO_ACTIVE_RATE: 0, PKS_EXPIRED: 1, PARAMETER_CHANGED: 0,
    NO_ACTIVE_APPROVER: 1, NO_ACTIVE_CREDIT_ADMIN: 0 }]);
  assert.deepEqual(await repo.attentionCounts(), {
    PROPERTY_NO_PHOTO: 2, PROPERTY_DRAFT: 1, NO_ACTIVE_RATE: 0, PKS_EXPIRED: 1, PARAMETER_CHANGED: 0,
    NO_ACTIVE_APPROVER: 1, NO_ACTIVE_CREDIT_ADMIN: 0,
  });
  mock.restoreAll();
  stubQuery([]);
  assert.equal((await repo.attentionCounts()).PROPERTY_DRAFT, 0);
});

test('pipeline: per status, filter cabang opsional', async () => {
  const query = stubQuery([{ STATUS: 'SUBMITTED', JUMLAH: 3, RATA_UMUR_HARI: 1.5 }]);
  assert.deepEqual(await repo.pipeline({ branchesId: 3 }), [{ status: 'SUBMITTED', jumlah: 3, rataUmurHari: 1.5 }]);
  assert.match(args(query)[0], /branches_id = :branchesId/);
  await repo.pipeline();
  assert.deepEqual(args(query, 1)[1].bind, {});
});

test('ping: mengukur waktu respons database', async () => {
  stubQuery([{ OK: 1 }]);
  const { responseMs } = await repo.ping();
  assert.equal(typeof responseMs, 'number');
  assert.ok(responseMs >= 0);
});
