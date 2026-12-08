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
    ['UNDER_REVIEW', 'DOCUMENT_VERIFICATION', 'REVISION_REQUESTED'],
    ['CREDIT_SCORING', 'UNDER_REVIEW', 'UNDER_REVIEW'],
    ['UNDER_REVIEW', 'APPROVED', 'APPLICATION_APPROVED'],
    ['UNDER_REVIEW', 'REJECTED', 'APPLICATION_REJECTED'],
  ];
  for (const [from, to, template] of cases) {
    assert.equal(render(from, to)?.template, template, `${from} -> ${to}`);
  }
  assert.equal(render('DOCUMENT_VERIFICATION', 'CREDIT_SCORING'), null);
});

test('nama pemohon di-escape di HTML', () => {
  const email = render(null, 'SUBMITTED', '<script>x</script>');
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.html, /&lt;script&gt;/);
});
