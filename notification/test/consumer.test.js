import test from 'node:test';
import assert from 'node:assert/strict';

import { decide } from '../src/messaging/consumer.js';
import { InvalidEventError } from '../src/notifications/applicationEvent.js';

test('berhasil -> ack', () => {
  assert.equal(decide(null, 0, 5), 'ack');
});

test('gagal sementara -> retry sampai jatah habis, lalu DLQ', () => {
  const error = new Error('SMTP timeout');
  assert.equal(decide(error, 0, 5), 'retry');
  assert.equal(decide(error, 3, 5), 'retry');
  assert.equal(decide(error, 4, 5), 'dead-letter');
});

test('pesan rusak -> langsung DLQ tanpa retry', () => {
  assert.equal(decide(new InvalidEventError('x'), 0, 5), 'dead-letter');
  assert.equal(decide(new SyntaxError('Unexpected token'), 0, 5), 'dead-letter');
});
