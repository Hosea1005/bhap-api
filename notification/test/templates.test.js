import test from 'node:test';
import assert from 'node:assert/strict';

import { renderApplicationStatusEmail } from '../src/notifications/templates.js';

const render = (fromStatus, toStatus, name = 'Andi') =>
  renderApplicationStatusEmail(
    { applicationsId: 1, applicationNumber: 'KPR-1', fromStatus, toStatus, applicant: { name } },
    { appBaseUrl: 'http://app.test' }
  );

test('setiap tahap progres punya email sendiri', () => {
  const cases = [
    [null, 'SUBMITTED', 'APPLICATION_SUBMITTED'],
    ['SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENTS_IN_VERIFICATION'],
    ['DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'REVISION_REQUESTED'],
    ['UNDER_REVIEW', 'DOCUMENT_REVISION', 'REVISION_REQUESTED'],
    ['DOCUMENT_REVISION', 'DOCUMENT_VERIFICATION', 'DOCUMENTS_IN_VERIFICATION'],
    ['CREDIT_SCORING', 'UNDER_REVIEW', 'UNDER_REVIEW'],
    ['UNDER_REVIEW', 'APPROVED', 'APPLICATION_APPROVED'],
    ['UNDER_REVIEW', 'REJECTED', 'APPLICATION_REJECTED'],
  ];
  for (const [from, to, template] of cases) {
    assert.equal(render(from, to)?.template, template, `${from} -> ${to}`);
  }
  assert.equal(render('DOCUMENT_VERIFICATION', 'CREDIT_SCORING'), null);
});

test('permintaan perbaikan menyebut tenggat bila ada', () => {
  const email = renderApplicationStatusEmail(
    {
      applicationsId: 7,
      applicationNumber: 'KPR-2026-0007',
      fromStatus: 'DOCUMENT_VERIFICATION',
      toStatus: 'DOCUMENT_REVISION',
      revisionDueDate: '2026-12-15',
      applicant: { name: 'Jasmine' },
    },
    { appBaseUrl: 'http://app' }
  );
  assert.match(email.text, /paling lambat 15 Desember 2026/);
});

test('nama pemohon di-escape di HTML', () => {
  const email = render(null, 'SUBMITTED', '<script>x</script>');
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.html, /&lt;script&gt;/);
});

test('email registrasi memakai layout BNI dan meng-escape nama', async () => {
  const { renderWelcomeEmail } = await import('../src/notifications/templates.js');
  const email = renderWelcomeEmail(
    { appUsersId: 1, name: '<b>Rina</b>', email: 'rina@example.com' },
    { appBaseUrl: 'http://app.test', occurredAt: '2026-12-10T02:46:00.000Z' }
  );
  assert.equal(email.template, 'USER_REGISTERED');
  assert.match(email.html, /#005E6A/i);
  assert.match(email.html, /BNI tidak pernah meminta/);
  assert.match(email.html, /&lt;b&gt;Rina&lt;\/b&gt;/);
  assert.doesNotMatch(email.html, /<b>Rina<\/b>/);
  assert.match(email.text, /http:\/\/app\.test/);
});

test('E2E-012: persetujuan memakai label "Persetujuan awal" dan tautan /pengajuan/:id', async () => {
  const { renderApplicationStatusPush } = await import('../src/notifications/templates.js');
  const email = render('UNDER_REVIEW', 'APPROVED');
  const push = renderApplicationStatusPush({
    applicationsId: 1, applicationNumber: 'KPR-1', fromStatus: 'UNDER_REVIEW', toStatus: 'APPROVED',
  });
  assert.equal(email.subject, 'Pengajuan KPR KPR-1 mendapat persetujuan awal');
  assert.match(email.text, /Persetujuan awal/);
  assert.match(email.text, /belum persetujuan kredit final/);
  for (const text of [email.subject, email.text, email.html, push.title, push.body]) {
    assert.doesNotMatch(text, /disetujui/i);
  }
});

test('semua email status menautkan ke /pengajuan/:id di web nasabah', () => {
  for (const to of ['SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'UNDER_REVIEW', 'APPROVED', 'REJECTED']) {
    const email = render('UNDER_REVIEW', to);
    assert.match(email.html, /href="http:\/\/app\.test\/pengajuan\/1"/, to);
    assert.doesNotMatch(email.html, /\/applications\//, to);
  }
});
