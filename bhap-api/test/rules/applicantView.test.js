import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applicantStatusFilter, applicantTimeline, finalDecisionOf, decisionFor, internalView, isPropertyUnavailable,
} from '../../src/rules/applicantView.js';

const row = (overrides) => ({
  action: 'APPROVE', actorRole: 'STAFF', notes: null, approvedAmount: null, approvedInstallment: null,
  suggestions: null, requestedDocs: null, dueDate: null, createdAt: 't', reviewerName: 'Siti', ...overrides,
});

test('filter status nasabah: PENDING_APPROVAL disembunyikan di balik UNDER_REVIEW', () => {
  assert.equal(applicantStatusFilter(undefined), undefined);
  assert.deepEqual(applicantStatusFilter([]), []);
  assert.deepEqual(applicantStatusFilter(['SUBMITTED', 'PENDING_APPROVAL']), ['SUBMITTED']);
  assert.deepEqual(applicantStatusFilter(['UNDER_REVIEW']), ['UNDER_REVIEW', 'PENDING_APPROVAL']);
});

test('timeline nasabah: aktivitas & transisi internal dibuang, catatan persetujuan dikosongkan', () => {
  const rows = applicantTimeline([
    { fromStatus: 'SUBMITTED', toStatus: 'SUBMITTED', event: 'DOCUMENT_UPLOADED' },
    { fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL' },
    { fromStatus: 'PENDING_APPROVAL', toStatus: 'UNDER_REVIEW' },
    { fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED', notes: 'catatan pemutus' },
    { fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED', notes: 'Bawa KTP' },
  ]);
  assert.deepEqual(rows, [
    { fromStatus: 'UNDER_REVIEW', toStatus: 'APPROVED', notes: null },
    { fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED', notes: 'Bawa KTP' },
  ]);
});

test('keputusan final: approver/amount diutamakan, fallback APPROVE apa pun, REJECT, selain itu null', () => {
  const recommend = row({ notes: 'rekomendasi' });
  const final = row({ actorRole: 'APPROVER' });
  assert.equal(finalDecisionOf('APPROVED', [recommend, final]), final);
  const legacy = row({ approvedAmount: 4e8 });
  assert.equal(finalDecisionOf('COMPLETED', [legacy, recommend]), legacy);
  assert.equal(finalDecisionOf('APPROVED', [recommend]), recommend);
  assert.equal(finalDecisionOf('APPROVED', []), null);
  const rejection = row({ action: 'REJECT', actorRole: 'APPROVER' });
  assert.equal(finalDecisionOf('REJECTED', [recommend, rejection]), rejection);
  assert.equal(finalDecisionOf('REJECTED', [recommend]), null);
  assert.equal(finalDecisionOf('UNDER_REVIEW', [recommend]), null);
});

test('keputusan untuk nasabah: disetujui (dari baris atau pengajuan), ditolak, revisi, lainnya', () => {
  const application = { status: 'APPROVED', loanAmount: '400000000', monthlyInstallment: '3200000', decidedAt: null };
  assert.deepEqual(decisionFor(application, []), {
    action: 'APPROVE', officerNote: null, approvedAmount: 4e8, monthlyInstallment: 3_200_000, suggestions: [], requestedDocs: [],
    dueDate: null, decidedAt: null, decidedByName: null,
  });
  const final = decisionFor({ ...application, decidedAt: 'd' }, [row({ actorRole: 'APPROVER', approvedAmount: 3e8, approvedInstallment: 2e6, reviewerName: 'Budi' })]);
  assert.equal(final.approvedAmount, 3e8);
  assert.equal(final.monthlyInstallment, 2e6);
  assert.equal(final.decidedAt, 'd');
  assert.equal(final.decidedByName, 'Budi');
  assert.equal(decisionFor(application, [row({ actorRole: 'APPROVER' })]).decidedAt, 't');

  assert.deepEqual(decisionFor({ status: 'REJECTED' }, [row({ action: 'REJECT', notes: 'DSR tinggi', suggestions: ['Kurangi cicilan'] })]), {
    action: 'REJECT', officerNote: 'DSR tinggi', approvedAmount: null, monthlyInstallment: null, suggestions: ['Kurangi cicilan'],
    requestedDocs: [], dueDate: null, decidedAt: 't', decidedByName: 'Siti',
  });
  assert.equal(decisionFor({ status: 'REJECTED' }, []), null);

  const revision = row({ action: 'REQUEST_REVISION', requestedDocs: ['KTP'], dueDate: '2027-01-05' });
  assert.deepEqual(decisionFor({ status: 'DOCUMENT_REVISION' }, [revision]).requestedDocs, ['KTP']);
  assert.equal(decisionFor({ status: 'DOCUMENT_REVISION' }, [row({ action: 'REQUEST_REVISION', actorRole: 'APPROVER' })]), null);
  assert.equal(decisionFor({ status: 'DOCUMENT_REVISION' }, [row({})]), null);
  assert.equal(decisionFor({ status: 'DOCUMENT_REVISION' }, []), null);
  assert.equal(decisionFor({ status: 'UNDER_REVIEW' }, [revision]), null);
});

test('tampilan internal petugas: rekomendasi, catatan pemutus, waktu kirim ke pemutus, pemutus', () => {
  const approvals = [
    row({ notes: 'Layak', createdAt: 't1' }),
    row({ action: 'REQUEST_REVISION', actorRole: 'APPROVER', notes: 'Cek slip', createdAt: 't2', reviewerName: 'Budi' }),
    row({ actorRole: 'APPROVER', notes: null, createdAt: 't3', reviewerName: 'Budi' }),
  ];
  const history = [
    { toStatus: 'PENDING_APPROVAL', changedAt: 'h1' },
    { toStatus: 'PENDING_APPROVAL', changedAt: 'h2', event: 'X' },
    { toStatus: 'APPROVED', changedAt: 'h3' },
  ];
  assert.deepEqual(internalView({ status: 'APPROVED', approverRevisionCount: '1', decidedAt: 'd' }, approvals, history, { propertyUnavailable: false }), {
    recommendation: { text: 'Layak', at: 't1', byName: 'Siti' },
    approverNote: { text: 'Cek slip', at: 't2', byName: 'Budi', action: 'REQUEST_REVISION' },
    approverRevisionCount: 1,
    submittedForApprovalAt: 'h1',
    decidedBy: { name: 'Budi', role: 'APPROVER', at: 'd' },
    propertyUnavailable: false,
  });
  assert.deepEqual(internalView({ status: 'UNDER_REVIEW' }, [], [], { propertyUnavailable: true }), {
    recommendation: null, approverNote: null, approverRevisionCount: 0, submittedForApprovalAt: null, decidedBy: null, propertyUnavailable: true,
  });
  assert.equal(internalView({ status: 'REJECTED' }, [row({ action: 'REJECT', createdAt: 'r' })], [], {}).decidedBy.at, 'r');
  assert.equal(internalView({ status: 'REJECTED' }, [], [], {}).decidedBy, null);
});

test('properti tidak tersedia: per status pengajuan dan kuota', () => {
  assert.equal(isPropertyUnavailable('UNDER_REVIEW', null), false);
  assert.equal(isPropertyUnavailable('REJECTED', { status: 'INACTIVE' }), false);
  assert.equal(isPropertyUnavailable('APPROVED', { status: 'INACTIVE' }), true);
  // Sudah disetujui: hanya terjual ke orang lain yang dihitung.
  assert.equal(isPropertyUnavailable('APPROVED', { status: 'AVAILABLE' }), false);
  assert.equal(isPropertyUnavailable('APPROVED', { status: 'SOLD', unitQuota: null }), true);
  assert.equal(isPropertyUnavailable('APPROVED', { status: 'SOLD', unitQuota: 5, unitsRemaining: 0 }), false);
  assert.equal(isPropertyUnavailable('AKAD_SCHEDULED', { status: 'SOLD', unitQuota: 5, unitsRemaining: 1 }), true);
  assert.equal(isPropertyUnavailable('COMPLETED', { status: 'SOLD', unitQuota: 5 }), false);
  // Belum disetujui.
  assert.equal(isPropertyUnavailable('UNDER_REVIEW', { status: 'SOLD' }), true);
  assert.equal(isPropertyUnavailable('UNDER_REVIEW', { status: 'AVAILABLE', unitQuota: null }), false);
  assert.equal(isPropertyUnavailable('UNDER_REVIEW', { status: 'AVAILABLE', unitQuota: 3, unitsRemaining: '0' }), true);
  assert.equal(isPropertyUnavailable('UNDER_REVIEW', { status: 'AVAILABLE', unitQuota: 3, unitsRemaining: 2 }), false);
});
