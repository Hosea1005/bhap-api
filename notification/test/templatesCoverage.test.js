import test from 'node:test';
import assert from 'node:assert/strict';

import { renderApplicationStatusPush, renderApplicationStatusEmail } from '../src/notifications/templates.js';
import { renderEmail } from '../src/notifications/emailLayout.js';
import { parseApplicationEvent, InvalidEventError } from '../src/notifications/applicationEvent.js';

const data = (fromStatus, toStatus, extra = {}) => ({
  applicationsId: 1,
  applicationNumber: 'KPR-1',
  fromStatus,
  toStatus,
  applicant: { appUsersId: 1, name: 'Andi', email: 'andi@example.com' },
  ...extra,
});

const akad = { scheduledAt: '2027-01-04T02:00:00.000Z', branchName: 'KC Sudirman' };

test('push: setiap status punya teks; tanpa nama atau email pemohon', () => {
  const cases = [
    [null, 'SUBMITTED', /sudah kami terima/],
    ['SUBMITTED', 'DOCUMENT_VERIFICATION', /KPR-1/],
    ['UNDER_REVIEW', 'DOCUMENT_REVISION', /Buka aplikasi untuk detailnya/],
    ['CREDIT_SCORING', 'UNDER_REVIEW', /KPR-1/],
    ['PENDING_APPROVAL', 'APPROVED', /disetujui/],
    ['APPROVED', 'AKAD_SCHEDULED', /sudah dijadwalkan/],
    ['AKAD_SCHEDULED', 'AKAD_SCHEDULED', /Jadwal akad kredit KPR-1 diubah\./],
    ['AKAD_SCHEDULED', 'COMPLETED', /Selamat atas rumah barumu/],
    ['UNDER_REVIEW', 'REJECTED', /KPR-1/],
  ];
  for (const [from, to, pattern] of cases) {
    const push = renderApplicationStatusPush(data(from, to));
    assert.match(push.body, pattern, `${from} -> ${to}`);
    assert.doesNotMatch(push.body, /Andi|andi@example\.com/);
    assert.deepEqual(push.data, { type: 'APPLICATION_STATUS', applicationsId: '1', applicationNumber: 'KPR-1', toStatus: to });
  }
});

test('push dan email akad diubah menyebut jadwal baru bila ada', () => {
  const push = renderApplicationStatusPush(data('AKAD_SCHEDULED', 'AKAD_SCHEDULED', { akad }));
  assert.match(push.body, /diubah menjadi .* di KC Sudirman/);
  const email = renderApplicationStatusEmail(data('AKAD_SCHEDULED', 'AKAD_SCHEDULED', { akad }), { appBaseUrl: 'http://a' });
  assert.match(email.text, /diubah menjadi .* di KC Sudirman/);
  const noAkad = renderApplicationStatusEmail(data('AKAD_SCHEDULED', 'AKAD_SCHEDULED'), { appBaseUrl: 'http://a' });
  assert.match(noAkad.text, /Jadwal akad kredit kamu diubah\./);
});

test('push transisi internal: null (tidak dikirim)', () => {
  assert.equal(renderApplicationStatusPush(data('UNDER_REVIEW', 'PENDING_APPROVAL')), null);
});

test('renderEmail minimal: tanpa detail, langkah, tombol, atau penutup', () => {
  const { html, text } = renderEmail({
    subject: 'S <b>',
    preheader: 'P',
    title: 'Judul',
    greeting: 'Halo,',
    paragraphs: ['Satu.'],
    now: new Date('2027-03-01T00:00:00Z'),
  });
  assert.match(html, /<title>S &lt;b&gt;<\/title>/);
  assert.match(html, /&copy; 2027 PT Bank Negara Indonesia/);
  assert.doesNotMatch(html, /<a /);
  assert.doesNotMatch(text, /Langkah selanjutnya/);
  assert.match(text, /^JUDUL\n\nHalo,\n\nSatu\.\n\nSalam hangat,/);

  const empty = renderEmail({ subject: 's', title: 't', greeting: 'g', paragraphs: [], details: [], steps: [] });
  assert.doesNotMatch(empty.text, /: /);
});

test('event dengan masalah di akar (bukan objek) dilaporkan sebagai (root)', () => {
  assert.throws(() => parseApplicationEvent(null), (error) => {
    assert.ok(error instanceof InvalidEventError);
    assert.match(error.message, /\(root\)/);
    return true;
  });
});
