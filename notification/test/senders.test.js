import test, { mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import nodemailer from 'nodemailer';

import EmailSender from '../src/email/EmailSender.js';
import LogEmailSender from '../src/email/LogEmailSender.js';
import SmtpEmailSender from '../src/email/SmtpEmailSender.js';
import PushSender, { maskToken } from '../src/push/PushSender.js';
import LogPushSender from '../src/push/LogPushSender.js';

afterEach(() => mock.restoreAll());

function recordingLogger() {
  const entries = [];
  return { entries, info: (obj, msg) => entries.push({ obj, msg }) };
}

test('kontrak EmailSender/PushSender: send wajib diimplementasikan, close tidak melakukan apa-apa', async () => {
  await assert.rejects(new EmailSender().send({}), /EmailSender.send\(\) belum diimplementasikan/);
  await new EmailSender().close();
  await assert.rejects(new PushSender().send([], {}), /PushSender.send\(\) belum diimplementasikan/);
  await assert.rejects(new PushSender().sendToTopic('t', {}), /PushSender.sendToTopic\(\) belum diimplementasikan/);
  await new PushSender().close();
});

test('maskToken: hanya 6 karakter terakhir; token pendek atau kosong tidak dibocorkan', () => {
  assert.equal(maskToken('dQw4w9WgXcQ-xyz789'), '…xyz789');
  assert.equal(maskToken('abc'), '…');
  assert.equal(maskToken(undefined), '…');
});

test('LogEmailSender: hanya subjek yang dicatat, bukan alamat atau isi', async () => {
  const logger = recordingLogger();
  const sender = new LogEmailSender(logger);
  assert.ok(sender instanceof EmailSender);
  await sender.send({ to: 'andi@example.com', subject: 'Halo', text: 'rahasia', html: '<p>rahasia</p>' });
  assert.deepEqual(logger.entries, [{ obj: { subject: 'Halo' }, msg: 'email (mode log, tidak benar-benar dikirim)' }]);
});

test('LogPushSender: semua perangkat dianggap terkirim, token di-mask', async () => {
  const logger = recordingLogger();
  const sender = new LogPushSender(logger);
  const result = await sender.send(
    [{ pushToken: 'token-hp-andi-123456', platform: 'android' }, { pushToken: 'ios-token-abcdef', platform: 'ios' }],
    { title: 'Judul', body: 'isi', data: {} }
  );
  assert.deepEqual(result, { sent: 2, invalid: [], failed: [] });
  assert.deepEqual(logger.entries[0].obj, { title: 'Judul', devices: ['android:…123456', 'ios:…abcdef'] });

  await sender.sendToTopic('announcements', { title: 'Promo' });
  assert.deepEqual(logger.entries[1], {
    obj: { title: 'Promo', topic: 'announcements' },
    msg: 'push topik (mode log, tidak benar-benar dikirim)',
  });
});

function stubTransport() {
  const transport = { sent: [], closed: false };
  transport.sendMail = async (mail) => transport.sent.push(mail);
  transport.close = () => { transport.closed = true; };
  const createTransport = mock.method(nodemailer, 'createTransport', () => transport);
  return { transport, createTransport };
}

test('SmtpEmailSender: transport pool dengan login, email dikirim dari alamat pengirim', async () => {
  const { transport, createTransport } = stubTransport();
  const sender = new SmtpEmailSender(
    { host: 'smtp.test', port: 587, secure: false, user: 'mailer', password: 'pw' },
    'BHAP <no-reply@bhap.test>'
  );
  const [options] = createTransport.mock.calls[0].arguments;
  assert.deepEqual(
    { host: options.host, port: options.port, secure: options.secure, auth: options.auth, pool: options.pool },
    { host: 'smtp.test', port: 587, secure: false, auth: { user: 'mailer', pass: 'pw' }, pool: true }
  );
  assert.equal(options.maxConnections, 2);

  await sender.send({ to: 'andi@example.com', subject: 'S', text: 'T', html: '<b>H</b>' });
  assert.deepEqual(transport.sent, [
    { from: 'BHAP <no-reply@bhap.test>', to: 'andi@example.com', subject: 'S', text: 'T', html: '<b>H</b>' },
  ]);

  await sender.close();
  assert.equal(transport.closed, true);
});

test('SmtpEmailSender: tanpa user (Mailpit) tidak memakai login; error SMTP diteruskan', async () => {
  const { transport, createTransport } = stubTransport();
  const sender = new SmtpEmailSender({ host: 'mailpit', port: 1025, secure: false, user: null, password: null }, 'x@y');
  assert.equal(createTransport.mock.calls[0].arguments[0].auth, undefined);

  transport.sendMail = async () => { throw new Error('421 service not available'); };
  await assert.rejects(sender.send({ to: 'a@b.c', subject: 's', text: 't', html: 'h' }), /421/);
});
