import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import HealthService from '../../src/services/healthService.js';
import NotificationService from '../../src/services/notificationService.js';
import AuditLogService from '../../src/services/auditLogService.js';
import DashboardService from '../../src/services/dashboardService.js';
import UnitOfWork from '../../src/database/UnitOfWork.js';
import User from '../../src/models/User.js';
import Application from '../../src/models/Application.js';
import { initTestDatabase } from '../helpers/db.js';
import { NotFoundError, ServiceUnavailableError } from '../../src/errors/index.js';

const nasabah = new User({ appUsersId: 7, role: 'NASABAH' });
const staff = new User({ appUsersId: 2, role: 'STAFF', branchesId: 3 });
const admin = new User({ appUsersId: 1, role: 'ADMIN' });

test('health: DB hidup -> ok dengan versi; DB mati -> 503', async () => {
  const health = await new HealthService({ dashboard: { ping: async () => {} }, version: '1.2.3' }).checkHealth();
  assert.equal(health.status, 'ok');
  assert.equal(health.version, '1.2.3');
  assert.deepEqual(health.services, { database: 'up' });
  assert.equal(new HealthService({ dashboard: {} }).version, 'unknown');
  await assert.rejects(new HealthService({ dashboard: { ping: async () => { throw new Error('ORA-12541'); } } }).checkHealth(),
    (e) => e instanceof ServiceUnavailableError && /Database sedang tidak bisa diakses/.test(e.message));
});

test('notifikasi: semua operasi dibatasi ke pemilik token', async () => {
  const inbox = {
    search: mock.fn(async () => ({ items: [], total: 0 })), countUnread: mock.fn(async () => 3),
    markRead: mock.fn(async (id) => (id === 404 ? 0 : 1)), markAllRead: mock.fn(async () => {}),
  };
  const svc = new NotificationService({ inboxNotifications: inbox });
  await svc.listNotifications({ actor: nasabah, unread: 'true', page: { page: 1 } });
  await svc.listNotifications({ actor: nasabah, page: { page: 1 } });
  assert.deepEqual(inbox.search.mock.calls.map((c) => c.arguments[1]), [{ unread: true }, { unread: false }]);
  assert.deepEqual(await svc.countUnread({ actor: nasabah }), { count: 3 });
  await svc.markRead({ actor: nasabah, id: 1 });
  assert.deepEqual(inbox.markRead.mock.calls[0].arguments, [1, 7]);
  await assert.rejects(svc.markRead({ actor: nasabah, id: 404 }), NotFoundError);
  await svc.markAllRead({ actor: nasabah });
  assert.deepEqual(inbox.markAllRead.mock.calls[0].arguments, [7]);
});

test('audit log: filter diteruskan apa adanya', async () => {
  const auditLogs = { search: mock.fn(async () => ({ items: [], total: 0 })) };
  await new AuditLogService({ auditLogs }).searchAuditLogs({ entityTypes: ['RATE'], entityId: 1, page: { page: 1 } });
  assert.deepEqual(auditLogs.search.mock.calls[0].arguments, [{ entityTypes: ['RATE'], entityId: 1 }, { page: 1 }]);
});

test('dashboard: petugas cabang terkunci ke cabangnya; admin bebas memilih', async () => {
  const dashboard = {
    summary: mock.fn(async () => ({ total: 5 })), byCity: mock.fn(async () => []), byBranch: mock.fn(async () => []),
    pipeline: mock.fn(async () => []),
    attentionCounts: async () => ({ PROPERTY_DRAFT: 2, NO_ACTIVE_RATE: 0, PKS_EXPIRED: 1 }),
  };
  const svc = new DashboardService({ dashboard });
  assert.deepEqual(await svc.getDashboardSummary({ actor: staff, from: '2026-12-01', branchesId: 99 }),
    { total: 5, period: { from: '2026-12-01', to: null } });
  assert.equal(dashboard.summary.mock.calls[0].arguments[0].branchesId, 3);
  await svc.getDashboardSummary({ actor: admin, branchesId: 99 });
  assert.equal(dashboard.summary.mock.calls[1].arguments[0].branchesId, 99);
  await svc.getDashboardSummary();
  assert.equal(dashboard.summary.mock.calls[2].arguments[0].branchesId, undefined);

  await svc.getDashboardByCity({ actor: staff });
  await svc.getDashboardByBranch({ actor: admin });
  await svc.getDashboardPipeline({ actor: new User({ role: 'APPROVER' }) });
  await svc.getDashboardByCity();
  await svc.getDashboardByBranch();
  await svc.getDashboardPipeline();
  assert.deepEqual(dashboard.byCity.mock.calls[0].arguments[0], { branchesId: 3 });
  assert.deepEqual(dashboard.byBranch.mock.calls[0].arguments[0], { branchesId: undefined });
  assert.deepEqual(dashboard.pipeline.mock.calls[0].arguments[0], { branchesId: null }, 'petugas tanpa cabang tidak melihat apa pun');

  assert.deepEqual(await svc.getDashboardAttention(), [
    { type: 'PROPERTY_DRAFT', count: 2, link: '/admin/properti' },
    { type: 'PKS_EXPIRED', count: 1, link: '/admin/developer' },
  ]);
});

test('UnitOfWork: transaksi Sequelize diberikan sebagai { transaction, connection }', async () => {
  const sequelize = await initTestDatabase();
  const transaction = { connection: { id: 'conn' } };
  mock.method(sequelize, 'transaction', async (work) => work(transaction));
  const result = await new UnitOfWork().run(async (tx) => tx);
  assert.deepEqual(result, { transaction, connection: transaction.connection });
  mock.restoreAll();
});

test('User: predikat peran, persetujuan data, email dinormalisasi, toJSON tanpa hash', () => {
  const user = new User({ appUsersId: 1, name: 'A', email: 'a@x', role: 'CREDIT_ADMIN', passwordHash: 'hash' });
  assert.equal(user.passwordHash, 'hash');
  assert.equal(new User({ role: 'NASABAH' }).passwordHash, null);
  assert.deepEqual(
    ['isAdmin', 'isStaff', 'isApprover', 'isCreditAdmin', 'isNasabah', 'isBranchOfficer', 'isOfficer'].map((m) => user[m]()),
    [false, false, false, true, false, true, true],
  );
  assert.equal(admin.isAdmin(), true);
  assert.equal(admin.canSeeAllApplications(), true);
  assert.equal(staff.isStaff(), true);
  assert.equal(new User({ role: 'APPROVER' }).isApprover(), true);
  assert.equal(nasabah.isNasabah(), true);
  assert.equal(nasabah.isOfficer(), false);
  assert.equal(nasabah.hasDataConsent(), false);
  assert.equal(new User({ role: 'NASABAH', dataConsentAt: new Date() }).hasDataConsent(), true);
  assert.equal(User.normalizeEmail('  Andi@Contoh.ID '), 'andi@contoh.id');
  const json = user.toJSON();
  assert.equal('passwordHash' in json, false);
  assert.deepEqual(Object.keys(json), ['appUsersId', 'name', 'email', 'role', 'phone', 'isActive', 'createdAt', 'updatedAt']);
  assert.equal(json.isActive, true);
});

test('Application: transisi status, final, sudah diputus, usia', () => {
  const app = new Application({ applicationsId: 12, appUsersId: 7, status: 'UNDER_REVIEW', birthDate: '1990-06-15' });
  assert.equal(app.canTransitionTo('PENDING_APPROVAL'), true);
  assert.equal(app.canTransitionTo('COMPLETED'), false);
  assert.throws(() => app.assertTransitionTo('COMPLETED'));
  app.assertTransitionTo('PENDING_APPROVAL');
  assert.equal(app.isFinal(), false);
  assert.equal(app.isDecided(), false);
  assert.equal(new Application({ status: 'REJECTED' }).isFinal(), true);
  assert.equal(new Application({ status: 'APPROVED' }).isDecided(), true);
  assert.equal(app.ageYearsAt(new Date('2026-06-14T00:00:00Z')), 35);
  assert.equal(app.ageYearsAt(new Date('2026-06-15T12:00:00Z')), 36);
  assert.equal(typeof app.ageYearsAt(), 'number');
});
