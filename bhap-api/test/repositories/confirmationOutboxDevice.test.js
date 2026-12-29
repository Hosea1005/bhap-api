import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { AppConfirmation, Application, Device, OutboxEvent } from '../../src/database/models/index.js';
import ConfirmationRepository from '../../src/repositories/confirmationRepository.js';
import OutboxRepository, { EVENT_TYPES } from '../../src/repositories/outboxRepository.js';
import DeviceRepository from '../../src/repositories/deviceRepository.js';
import { requestContextMiddleware } from '../../src/utils/requestContext.js';
import pii from '../../src/database/pii.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

// ---- ConfirmationRepository ---------------------------------------------------------

const confirmations = new ConfirmationRepository();
const confirmationRow = {
  confirmationId: 'c-1', applicationsId: null, appUsersId: 7, channel: 'WONDR', status: 'PENDING',
  createdAt: new Date('2026-12-29T00:00:00Z'), expiresAt: new Date('2026-12-29T00:05:00Z'), decidedAt: null,
};

test('konfirmasi dibuat dengan kedaluwarsa dari jam database lalu dibaca ulang', async () => {
  const { create, findByPk } = stubModel(AppConfirmation, { create: {}, findByPk: confirmationRow });
  const created = await confirmations.create({ confirmationId: 'c-1', appUsersId: 7, channel: 'WONDR', status: 'PENDING', ttlSeconds: '300' }, TX);

  assert.equal(created.createdAt, '2026-12-29T00:00:00.000Z');
  assert.equal(created.applicationsId, null);
  const [values, options] = args(create);
  assert.equal(literalText(values.expiresAt), "SYSTIMESTAMP + NUMTODSINTERVAL(300, 'SECOND')");
  assert.equal(values.decidedAt, null);
  assert.equal(options.transaction, TX.transaction);
  assert.equal(args(findByPk)[1].transaction, TX.transaction);

  await confirmations.create({ confirmationId: 'c-2', applicationsId: 12, appUsersId: 7, channel: 'WONDR', status: 'APPROVED', ttlSeconds: 60 });
  assert.equal(literalText(args(create, 1)[0].decidedAt), 'SYSTIMESTAMP');
});

test('ttl/jendela bukan angka ditolak sebelum masuk SQL', async () => {
  await assert.rejects(confirmations.create({ ttlSeconds: '60; DROP' }), /ttlSeconds tidak valid/);
  await assert.rejects(confirmations.consume({ useWindowSeconds: 'x' }), /useWindowSeconds tidak valid/);
});

test('findById: tidak ada -> null; decidedAt dan applicationsId terisi diteruskan', async () => {
  stubModel(AppConfirmation, { findByPk: null });
  assert.equal(await confirmations.findById('x'), null);
  mock.restoreAll();
  stubModel(AppConfirmation, { findByPk: { ...confirmationRow, applicationsId: 12, decidedAt: new Date('2026-12-29T00:01:00Z') } });
  const found = await confirmations.findById('c-1');
  assert.equal(found.applicationsId, 12);
  assert.equal(found.decidedAt, '2026-12-29T00:01:00.000Z');
});

test('expire, approve, dan consume memakai kondisi status serta jam database', async () => {
  const { update } = stubModel(AppConfirmation, { update: [1] });
  await confirmations.expireDue(12, TX);
  await confirmations.expireDueForUser(7, TX);
  await confirmations.approvePendingForUser(7, TX);
  await confirmations.approvePending(12, TX);
  assert.equal(await confirmations.consume({ confirmationId: 'c-1', appUsersId: 7, applicationsId: 12, useWindowSeconds: 600 }, TX), 1);

  const [expire, expireUser, approveUser, approve, consume] = update.mock.calls.map((c) => c.arguments);
  assert.equal(expire[0].status, 'EXPIRED');
  assert.equal(literalText(expire[0].decidedAt), 'EXPIRES_AT');
  assert.equal(expire[1].where.applicationsId, 12);
  assert.equal(literalText(expire[1].where.expiresAt[Op.lte]), 'CAST(SYSTIMESTAMP AS TIMESTAMP)');
  assert.equal(expireUser[1].where.applicationsId, null);
  assert.equal(approveUser[0].status, 'APPROVED');
  assert.equal(literalText(approveUser[1].where.expiresAt[Op.gt]), 'CAST(SYSTIMESTAMP AS TIMESTAMP)');
  assert.equal(approve[1].where.applicationsId, 12);
  assert.deepEqual(consume[0], { applicationsId: 12 });
  assert.equal(consume[1].where.status, 'APPROVED');
  assert.match(literalText(consume[1].where.decidedAt[Op.gt]), /NUMTODSINTERVAL\(600, 'SECOND'\)/);
  for (const call of [expire, expireUser, approveUser, approve, consume]) assert.equal(call[1].transaction, TX.transaction);
});

// ---- DeviceRepository ---------------------------------------------------------------

const devices = new DeviceRepository();
const deviceRow = { devicesId: 3, appUsersId: 7, platform: 'android', registeredAt: new Date('2026-12-29T00:00:00Z') };

test('upsert: token yang sudah ada dipindah ke pengguna ini', async () => {
  const { update, create } = stubModel(Device, { update: [1], create: {}, findOne: deviceRow });
  const device = await devices.upsert({ appUsersId: 7, pushToken: 'tok', platform: 'android' });
  assert.deepEqual(device, { devicesId: 3, appUsersId: 7, platform: 'android', registeredAt: '2026-12-29T00:00:00.000Z' });
  assert.deepEqual(args(update)[1].where, { pushToken: 'tok' });
  assert.equal(create.mock.callCount(), 0);
});

test('upsert: token baru dibuat; balapan unique dipindah; error lain diteruskan', async () => {
  const fresh = stubModel(Device, { update: [0], create: {}, findOne: deviceRow });
  await devices.upsert({ appUsersId: 7, pushToken: 'baru', platform: 'ios' });
  assert.deepEqual(args(fresh.create)[0], { appUsersId: 7, pushToken: 'baru', platform: 'ios' });

  mock.restoreAll();
  const race = stubModel(Device, {
    update: [0],
    create: () => { throw Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }); },
    findOne: null,
  });
  assert.equal(await devices.upsert({ appUsersId: 7, pushToken: 'balap', platform: 'ios' }), null);
  assert.equal(race.update.mock.callCount(), 2);

  mock.restoreAll();
  stubModel(Device, { update: [0], create: () => { throw new Error('ORA-12541'); } });
  await assert.rejects(devices.upsert({ appUsersId: 7, pushToken: 'x', platform: 'ios' }), /ORA-12541/);
});

test('remove dan listPushTargets (token segar, maksimal sekian perangkat)', async () => {
  const { destroy, findAll } = stubModel(Device, { destroy: 1, findAll: [{ pushToken: 'a', platform: 'ios', devicesId: 1 }] });
  assert.equal(await devices.remove({ appUsersId: 7, pushToken: 'a' }), 1);
  assert.deepEqual(args(destroy)[0].where, { appUsersId: 7, pushToken: 'a' });

  assert.deepEqual(await devices.listPushTargets(7, TX), [{ pushToken: 'a', platform: 'ios' }]);
  const [options] = args(findAll);
  assert.match(literalText(options.where.registeredAt[Op.gte]), /NUMTODSINTERVAL\(\d+, 'DAY'\)/);
  assert.equal(typeof options.limit, 'number');
  assert.equal(options.transaction, TX.transaction);
});

// ---- OutboxRepository ---------------------------------------------------------------

const outbox = new OutboxRepository();

function withTrace(traceId, work) {
  return new Promise((resolve, reject) => {
    requestContextMiddleware({ id: traceId }, {}, () => work().then(resolve, reject));
  });
}

test('status pengajuan: payload lengkap dengan HP tujuan push dan traceId request', async () => {
  stubModel(Application, { findByPk: {
    applicationsId: 12, applicationNumber: 'KPR-2026-0012', revisionDueDate: new Date('2027-01-05T00:00:00Z'),
    applicant: { appUsersId: 7, name: 'enc-nama', email: 'enc-email' },
  } });
  stubModel(Device, { findAll: [{ pushToken: 'tok', platform: 'android' }] });
  const { create } = stubModel(OutboxEvent, { create: {} });

  await withTrace('trace-12', () => outbox.addApplicationStatusChanged({
    applicationsId: 12, fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED',
    akad: { scheduledAt: '2027-01-04T02:00:00Z', branchName: 'KC Bekasi' },
  }, TX));

  const [values, options] = args(create);
  assert.equal(values.eventType, EVENT_TYPES.APPLICATION_STATUS_CHANGED);
  assert.equal(values.traceId, 'trace-12');
  assert.equal(values.eventId.length, 36);
  assert.equal(options.transaction, TX.transaction);
  assert.deepEqual(JSON.parse(values.payload), {
    applicationsId: 12, applicationNumber: 'KPR-2026-0012', fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED',
    revisionDueDate: '2027-01-05', akad: { scheduledAt: '2027-01-04T02:00:00.000Z', branchName: 'KC Bekasi' },
    // Masih terenkripsi di outbox; relay mendekripsi tepat sebelum publish.
    applicant: { appUsersId: 7, name: 'enc-nama', email: 'enc-email' },
    devices: [{ pushToken: 'tok', platform: 'android' }],
  });
});

test('status pengajuan tanpa akad dan tanpa traceId; pengajuan hilang = bug pemanggil', async () => {
  stubModel(Application, { findByPk: { applicationsId: 12, applicationNumber: 'K', revisionDueDate: null, applicant: { appUsersId: 7 } } });
  stubModel(Device, { findAll: [] });
  const { create } = stubModel(OutboxEvent, { create: {} });
  await outbox.addApplicationStatusChanged({ applicationsId: 12, toStatus: 'SUBMITTED' });
  const payload = JSON.parse(args(create)[0].payload);
  assert.equal(payload.fromStatus, null);
  assert.equal('akad' in payload, false);
  assert.equal(payload.applicant.name, null);
  assert.equal(args(create)[0].traceId, null);

  mock.restoreAll();
  stubModel(Application, { findByPk: null });
  await assert.rejects(outbox.addApplicationStatusChanged({ applicationsId: 404, toStatus: 'X' }), /pengajuan 404 tidak ditemukan/);
});

test('pengumuman dicatat sebagai event announcement.published', async () => {
  const { create } = stubModel(OutboxEvent, { create: {} });
  await outbox.addAnnouncementPublished({ announcementId: 'promo1', title: 'Promo', body: 'Isi', category: 'PROMO' });
  assert.equal(args(create)[0].eventType, 'announcement.published');
  assert.deepEqual(JSON.parse(args(create)[0].payload), { announcementId: 'promo1', title: 'Promo', body: 'Isi', category: 'PROMO' });
});

test('lockPending: FOR UPDATE SKIP LOCKED dengan batas baris; payload didekripsi', async () => {
  const execute = mock.fn(async () => ({ rows: [
    { OUTBOX_EVENTS_ID: 1, EVENT_ID: 'e1', EVENT_TYPE: 'x', PAYLOAD: JSON.stringify({ applicant: { name: pii().encrypt('Andi') } }), ATTEMPTS: 0 },
    { OUTBOX_EVENTS_ID: 2, EVENT_ID: 'e2', EVENT_TYPE: 'x', PAYLOAD: { title: 'sudah objek' }, ATTEMPTS: 1 },
  ] }));
  const rows = await outbox.lockPending(25, { connection: { execute } });

  assert.equal(rows[0].payload.applicant.name, 'Andi');
  assert.deepEqual(rows[1].payload, { title: 'sudah objek' });
  assert.equal(rows[0].outboxEventsId, 1);
  const [sql, binds, options] = execute.mock.calls[0].arguments;
  assert.match(sql, /FOR UPDATE SKIP LOCKED/);
  assert.deepEqual(binds, {});
  assert.deepEqual(options, { maxRows: 25, autoCommit: false });
});

test('markPublished dan markFailed (pesan dipotong 500)', async () => {
  const { update } = stubModel(OutboxEvent, { update: [1] });
  await outbox.markPublished(1, TX);
  await outbox.markFailed(1, 'x'.repeat(600), TX);
  await outbox.markFailed(1, undefined);
  assert.equal(literalText(args(update)[0].publishedAt), 'SYSTIMESTAMP');
  assert.equal(args(update)[0].lastError, null);
  assert.equal(args(update, 1)[0].lastError.length, 500);
  assert.equal(args(update, 2)[0].lastError, '');
  assert.deepEqual(args(update, 1)[1].where, { outboxEventsId: 1 });
});
