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
    ['PENDING_APPROVAL', 'APPROVED', 'APPLICATION_APPROVED'],
    ['UNDER_REVIEW', 'APPROVED', 'APPLICATION_APPROVED'],
    ['UNDER_REVIEW', 'REJECTED', 'APPLICATION_REJECTED'],
    ['PENDING_APPROVAL', 'REJECTED', 'APPLICATION_REJECTED'],
    ['APPROVED', 'AKAD_SCHEDULED', 'AKAD_SCHEDULED'],
    ['AKAD_SCHEDULED', 'AKAD_SCHEDULED', 'AKAD_RESCHEDULED'],
    ['AKAD_SCHEDULED', 'COMPLETED', 'AKAD_COMPLETED'],
  ];
  for (const [from, to, template] of cases) {
    assert.equal(render(from, to)?.template, template, `${from} -> ${to}`);
  }
  assert.equal(render('DOCUMENT_VERIFICATION', 'CREDIT_SCORING'), null);
  // Bolak-balik internal analis <-> pemutus tidak dikirimi email.
  assert.equal(render('UNDER_REVIEW', 'PENDING_APPROVAL'), null);
  assert.equal(render('PENDING_APPROVAL', 'UNDER_REVIEW'), null);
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

test('E2E-012: persetujuan memakai label "Disetujui" dan tautan /pengajuan/:id', async () => {
  const { renderApplicationStatusPush } = await import('../src/notifications/templates.js');
  const email = render('PENDING_APPROVAL', 'APPROVED');
  const push = renderApplicationStatusPush({
    applicationsId: 1, applicationNumber: 'KPR-1', fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED',
  });
  assert.equal(email.subject, 'Pengajuan KPR KPR-1 disetujui');
  assert.match(email.text, /Disetujui/);
  assert.equal(push.body, 'KPR-1 disetujui. Cabang akan mengabarimu jadwal akad kredit.');
  for (const text of [email.subject, email.text, email.html, push.title, push.body]) {
    assert.doesNotMatch(text, /persetujuan awal/i);
  }
});

test('akad dijadwalkan dan diubah menyebut waktu WIB dan cabang, tanpa catatan petugas', async () => {
  const { renderApplicationStatusPush } = await import('../src/notifications/templates.js');
  const base = { applicationsId: 8, applicationNumber: 'KPR-2026-0008', applicant: { name: 'Andi' } };
  const akad = { scheduledAt: '2026-12-14T03:00:00.000Z', branchName: 'KC Bekasi (dummy)' };

  const scheduled = renderApplicationStatusPush({ ...base, fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED', akad });
  assert.equal(
    scheduled.body,
    'Akad kredit KPR-2026-0008 dijadwalkan Senin, 14 Desember 2026 pukul 10.00 WIB di KC Bekasi (dummy). Buka detail untuk membaca catatan petugas dan SPK.'
  );

  const moved = renderApplicationStatusPush({
    ...base, fromStatus: 'AKAD_SCHEDULED', toStatus: 'AKAD_SCHEDULED',
    akad: { scheduledAt: '2026-12-16T06:00:00.000Z', branchName: 'KC Bekasi (dummy)' },
  });
  assert.equal(moved.template, 'AKAD_RESCHEDULED');
  assert.match(moved.body, /diubah menjadi Rabu, 16 Desember 2026 pukul 13\.00 WIB di KC Bekasi \(dummy\)/);

  const email = renderApplicationStatusEmail(
    { ...base, fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED', akad },
    { appBaseUrl: 'http://app.test' }
  );
  assert.match(email.text, /Senin, 14 Desember 2026 pukul 10\.00 WIB di KC Bekasi/);

  // Event tanpa data akad tetap punya teks yang masuk akal.
  const noAkad = renderApplicationStatusPush({ ...base, fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED' });
  assert.match(noAkad.body, /sudah dijadwalkan/);
});

test('akad selesai', async () => {
  const { renderApplicationStatusPush } = await import('../src/notifications/templates.js');
  const push = renderApplicationStatusPush({
    applicationsId: 8, applicationNumber: 'KPR-2026-0008', fromStatus: 'AKAD_SCHEDULED', toStatus: 'COMPLETED',
  });
  assert.equal(push.body, 'Akad kredit KPR-2026-0008 sudah selesai. Selamat atas rumah barumu!');
});

test('semua email status menautkan ke /pengajuan/:id di web nasabah', () => {
  for (const to of ['SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'UNDER_REVIEW', 'APPROVED',
    'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED']) {
    const email = render('UNDER_REVIEW', to);
    assert.match(email.html, /href="http:\/\/app\.test\/pengajuan\/1"/, to);
    assert.doesNotMatch(email.html, /\/applications\//, to);
  }
});
