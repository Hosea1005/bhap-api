import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { InboxNotification, PropertyImage } from '../../src/database/models/index.js';
import PropertyImageRepository from '../../src/repositories/propertyImageRepository.js';
import InboxNotificationRepository from '../../src/repositories/inboxNotificationRepository.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

const images = new PropertyImageRepository();
const imageRow = { propertyImagesId: 4, propertiesId: 3, url: 'a.jpg', isPrimary: 1, sortOrder: 0 };

test('gambar properti: baca, daftar, dan buat (default bukan utama)', async () => {
  const { findAll, create } = stubModel(PropertyImage, { findByPk: imageRow, findAll: [{ ...imageRow, isPrimary: 0 }], create: { propertyImagesId: 4 } });
  assert.equal((await images.findById(4, TX)).isPrimary, true);
  assert.equal((await images.listByProperty(3))[0].isPrimary, false);
  assert.deepEqual(args(findAll)[0].where, { propertiesId: 3 });

  await images.create({ propertiesId: 3, url: 'b.jpg' }, TX);
  assert.deepEqual(args(create)[0], { propertiesId: 3, url: 'b.jpg', isPrimary: 0, sortOrder: 0 });
  await images.create({ propertiesId: 3, url: 'c.jpg', isPrimary: true, sortOrder: 2 });
  assert.equal(args(create, 1)[0].isPrimary, 1);

  mock.restoreAll();
  stubModel(PropertyImage, { findByPk: null });
  assert.equal(await images.findById(404), null);
});

test('gambar properti: ganti utama dan hapus', async () => {
  const { update, destroy } = stubModel(PropertyImage, { update: [1], destroy: 1, findByPk: imageRow });
  await images.clearPrimary(3, TX);
  assert.deepEqual(args(update)[0], { isPrimary: 0 });
  assert.deepEqual(args(update)[1].where, { propertiesId: 3, isPrimary: 1 });
  assert.equal((await images.setPrimary(4, TX)).propertyImagesId, 4);
  assert.deepEqual(args(update, 1)[1].where, { propertyImagesId: 4 });
  await images.removeByProperty(3, TX);
  await images.remove(4, TX);
  assert.deepEqual(args(destroy)[0].where, { propertiesId: 3 });
  assert.deepEqual(args(destroy, 1)[0].where, { propertyImagesId: 4 });
  assert.equal(args(destroy, 1)[0].transaction, TX.transaction);
});

const inbox = new InboxNotificationRepository();

test('kotak masuk: daftar semua/belum dibaca dengan nomor pengajuan', async () => {
  const at = new Date('2026-12-29T00:00:00Z');
  const { count, findAll } = stubModel(InboxNotification, { count: 2, findAll: [
    { notificationsId: 1, type: 'APPROVED', title: 't', body: 'b', applicationsId: 12, createdAt: at, readAt: at, application: { applicationNumber: 'KPR-1' } },
    { notificationsId: 2, type: 'PROMO', title: 't', body: 'b', createdAt: at, application: null },
  ] });
  const result = await inbox.search(7, {}, { page: 1, pageSize: 20 });
  assert.equal(result.total, 2);
  assert.equal(result.items[0].applicationNumber, 'KPR-1');
  assert.equal(result.items[1].applicationsId, null);
  assert.equal(result.items[1].applicationNumber, null);
  assert.equal(result.items[1].readAt, null);
  assert.deepEqual(args(count)[0].where, { appUsersId: 7 });
  assert.equal(args(findAll)[0].limit, 20);

  await inbox.search(7, { unread: true }, { page: 1, pageSize: 20 });
  await inbox.search(7, undefined, { page: 1, pageSize: 20 });
  assert.deepEqual(args(count, 1)[0].where, { appUsersId: 7, readAt: null });
});

test('kotak masuk: hitung belum dibaca, tandai satu (idempoten) dan semua', async () => {
  const { count, update } = stubModel(InboxNotification, { count: 3, update: [1] });
  assert.equal(await inbox.countUnread(7), 3);
  assert.deepEqual(args(count)[0].where, { appUsersId: 7, readAt: null });

  assert.equal(await inbox.markRead(1, 7), 1);
  assert.equal(literalText(args(update)[0].readAt), 'COALESCE(READ_AT, SYSTIMESTAMP)');
  assert.deepEqual(args(update)[1].where, { notificationsId: 1, appUsersId: 7 });

  await inbox.markAllRead(7);
  assert.equal(literalText(args(update, 1)[0].readAt), 'SYSTIMESTAMP');
  assert.deepEqual(args(update, 1)[1].where, { appUsersId: 7, readAt: null });
});
