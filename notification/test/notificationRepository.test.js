import test, { mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import Notification from '../src/database/models/Notification.js';
import NotificationRepository, { CHANNELS } from '../src/repositories/notificationRepository.js';

afterEach(() => mock.restoreAll());

const repo = new NotificationRepository();
const literal = (value) => value?.val;

function stubUpdate(affected = 1) {
  return mock.method(Notification, 'update', async () => [affected]);
}

test('CHANNELS sesuai constraint database dan tidak bisa diubah', () => {
  assert.deepEqual({ ...CHANNELS }, { EMAIL: 'EMAIL', PUSH: 'PUSH' });
  assert.ok(Object.isFrozen(CHANNELS));
});

test('findByEvent: mencari per event dan saluran (default EMAIL), attempts jadi angka', async () => {
  const findOne = mock.method(Notification, 'findOne', async () => ({
    notificationsId: 5, eventId: 'evt', status: 'PENDING', attempts: '2', extra: 'x',
  }));
  assert.deepEqual(await repo.findByEvent('evt'), { notificationsId: 5, eventId: 'evt', status: 'PENDING', attempts: 2 });
  const [query] = findOne.mock.calls[0].arguments;
  assert.deepEqual(query.where, { eventId: 'evt', channel: 'EMAIL' });
  assert.equal(query.raw, true);

  await repo.findByEvent('evt', CHANNELS.PUSH);
  assert.equal(findOne.mock.calls[1].arguments[0].where.channel, 'PUSH');
});

test('findByEvent: tidak ada baris -> null', async () => {
  mock.method(Notification, 'findOne', async () => null);
  assert.equal(await repo.findByEvent('evt'), null);
});

const pending = {
  eventId: 'evt', eventType: 'user.registered', template: 'WELCOME', recipientUserId: 7, subject: 'Halo',
};

test('createPending: menyimpan baris lalu mengembalikan versi database; nilai kosong jadi null', async () => {
  const create = mock.method(Notification, 'create', async () => ({}));
  mock.method(Notification, 'findOne', async () => ({ notificationsId: 1, eventId: 'evt', status: 'PENDING', attempts: 0 }));

  const record = await repo.createPending({ ...pending, subject: 'x'.repeat(250) });
  assert.equal(record.notificationsId, 1);
  const [row] = create.mock.calls[0].arguments;
  assert.equal(row.channel, 'EMAIL');
  assert.equal(row.subject.length, 200);
  assert.equal(row.recipientEmail, null);
  assert.equal(row.referenceId, null);
  assert.equal(row.traceId, null);
});

test('createPending: nilai opsional diteruskan apa adanya', async () => {
  const create = mock.method(Notification, 'create', async () => ({}));
  mock.method(Notification, 'findOne', async () => null);
  await repo.createPending({
    ...pending, channel: 'PUSH', recipientEmail: 'a***@x.com', referenceId: 'KPR-1', traceId: 't-1',
  });
  const [row] = create.mock.calls[0].arguments;
  assert.equal(row.channel, 'PUSH');
  assert.equal(row.recipientEmail, 'a***@x.com');
  assert.equal(row.referenceId, 'KPR-1');
  assert.equal(row.traceId, 't-1');
});

for (const [label, error] of [
  ['UniqueConstraintError Sequelize', { name: 'SequelizeUniqueConstraintError' }],
  ['ORA-00001 dibungkus (original.errorNum)', { original: { errorNum: 1 } }],
  ['ORA-00001 langsung (errorNum)', { errorNum: 1 }],
]) {
  test(`createPending: baris sudah ada (${label}) -> mengembalikan baris yang ada`, async () => {
    mock.method(Notification, 'create', async () => { throw Object.assign(new Error('dup'), error); });
    mock.method(Notification, 'findOne', async () => ({ notificationsId: 9, eventId: 'evt', status: 'SENT', attempts: 1 }));
    const record = await repo.createPending(pending);
    assert.equal(record.status, 'SENT');
  });
}

test('createPending: error lain dilempar', async () => {
  mock.method(Notification, 'create', async () => { throw new Error('ORA-12541: no listener'); });
  await assert.rejects(repo.createPending(pending), /ORA-12541/);
  mock.method(Notification, 'create', async () => { throw null; });
  await assert.rejects(repo.createPending(pending));
});

test('claim: satu UPDATE bersyarat, lease masuk sebagai angka', async () => {
  const update = stubUpdate(1);
  assert.equal(await repo.claim(3, '60'), true);
  const [values, { where }] = update.mock.calls[0].arguments;
  assert.equal(values.status, 'SENDING');
  assert.equal(literal(values.lockedUntil), "SYSTIMESTAMP + NUMTODSINTERVAL(60, 'SECOND')");
  assert.equal(literal(values.updatedAt), 'SYSTIMESTAMP');
  assert.equal(where.notificationsId, 3);
  const [free, expired] = where[Op.or];
  assert.deepEqual(free.status[Op.in], ['PENDING', 'FAILED']);
  assert.equal(expired.status, 'SENDING');
  assert.equal(literal(expired.lockedUntil[Op.lt]), 'SYSTIMESTAMP');
});

test('claim: tidak ada baris yang berubah -> false', async () => {
  stubUpdate(0);
  assert.equal(await repo.claim(3, 60), false);
});

test('claim: lease bukan angka ditolak sebelum menyentuh database (cegah SQL injection)', async () => {
  const update = stubUpdate();
  await assert.rejects(repo.claim(3, '60); DROP TABLE x'), /leaseSeconds tidak valid/);
  assert.equal(update.mock.callCount(), 0);
});

test('markSent: SENT, attempts+1, catatan push dipotong 500; tanpa catatan -> null', async () => {
  const update = stubUpdate();
  await repo.markSent(4);
  let [values, options] = update.mock.calls[0].arguments;
  assert.equal(values.status, 'SENT');
  assert.equal(literal(values.attempts), 'ATTEMPTS + 1');
  assert.equal(literal(values.sentAt), 'SYSTIMESTAMP');
  assert.equal(values.lockedUntil, null);
  assert.equal(values.lastError, null);
  assert.deepEqual(options.where, { notificationsId: 4 });

  await repo.markSent(4, 'y'.repeat(600));
  [values] = update.mock.calls[1].arguments;
  assert.equal(values.lastError.length, 500);
});

test('recordAttemptError: kembali PENDING agar bisa diklaim lagi; pesan kosong aman', async () => {
  const update = stubUpdate();
  await repo.recordAttemptError(4, 'SMTP timeout');
  let [values] = update.mock.calls[0].arguments;
  assert.equal(values.status, 'PENDING');
  assert.equal(values.lockedUntil, null);
  assert.equal(values.lastError, 'SMTP timeout');

  await repo.recordAttemptError(4, undefined);
  [values] = update.mock.calls[1].arguments;
  assert.equal(values.lastError, '');
});

test('markFailed: hanya baris PENDING/SENDING; alasan lama tidak ditimpa', async () => {
  const update = stubUpdate();
  await repo.markFailed('evt', 'jatah habis');
  assert.equal(update.mock.callCount(), 2);

  const [first, { where: firstWhere }] = update.mock.calls[0].arguments;
  assert.equal(first.status, 'FAILED');
  assert.equal(first.lastError, 'jatah habis');
  assert.equal(firstWhere.lastError, null);
  assert.deepEqual(firstWhere.status[Op.in], ['PENDING', 'SENDING']);

  const [second, { where: secondWhere }] = update.mock.calls[1].arguments;
  assert.equal('lastError' in second, false);
  assert.equal('lastError' in secondWhere, false);
  assert.equal(secondWhere.eventId, 'evt');

  await repo.markFailed('evt');
  assert.equal(update.mock.calls[2].arguments[0].lastError, '');
});

test('markFailedById: FAILED langsung untuk satu baris', async () => {
  const update = stubUpdate();
  await repo.markFailedById(8, 'semua token mati');
  const [values, { where }] = update.mock.calls[0].arguments;
  assert.equal(values.status, 'FAILED');
  assert.equal(literal(values.attempts), 'ATTEMPTS + 1');
  assert.equal(values.lastError, 'semua token mati');
  assert.deepEqual(where, { notificationsId: 8 });

  await repo.markFailedById(8);
  assert.equal(update.mock.calls[1].arguments[0].lastError, '');
});
