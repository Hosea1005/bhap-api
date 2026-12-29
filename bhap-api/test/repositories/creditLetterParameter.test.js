import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { CreditLetter, SimulationParameter } from '../../src/database/models/index.js';
import CreditLetterRepository from '../../src/repositories/creditLetterRepository.js';
import SimulationParameterRepository from '../../src/repositories/simulationParameterRepository.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

test('SPK: versi terbaru per pengajuan dan pencatatan versi baru', async () => {
  const letters = new CreditLetterRepository();
  const at = new Date('2026-12-29T00:00:00Z');
  const { findOne, create } = stubModel(CreditLetter, { findOne: { creditLettersId: 1, version: 2, generatedAt: at }, create: {} });
  assert.deepEqual(await letters.findLatest(12, TX), { creditLettersId: 1, version: 2, generatedAt: at.toISOString() });
  assert.deepEqual(args(findOne)[0].where, { applicationsId: 12 });
  assert.deepEqual(args(findOne)[0].order, [['version', 'DESC']]);

  const data = { applicationsId: 12, letterNumber: 'SPK/1', version: 3, storagePath: 'spk.pdf', akadSchedulesId: 4, generatedBy: 2 };
  await letters.create(data, TX);
  assert.deepEqual(args(create)[0], data);
  assert.equal(args(create)[1].transaction, TX.transaction);

  mock.restoreAll();
  stubModel(CreditLetter, { findOne: null });
  assert.equal(await letters.findLatest(12), null);
});

test('parameter simulasi: satu baris, angka dari DB jadi Number, null tetap null', async () => {
  const params = new SimulationParameterRepository();
  const { findOne, update } = stubModel(SimulationParameter, {
    findOne: { dsrLimitPercent: '40', dpMinPercent: null, previewRatesId: 1, updatedAt: 'kemarin' },
    update: [1],
  });
  const row = await params.get(TX);
  assert.equal(row.dsrLimitPercent, 40);
  assert.equal(row.dpMinPercent, null);
  assert.equal(row.updatedAt, 'kemarin');
  assert.deepEqual(args(findOne)[0].where, { parametersId: 1 });

  await params.update({ dsrLimitPercent: 35, kolomAsing: 1 }, 2, TX);
  const [values, options] = args(update);
  assert.equal(values.dsrLimitPercent, 35);
  assert.equal('kolomAsing' in values, false);
  assert.equal(values.updatedBy, 2);
  assert.equal(literalText(values.updatedAt), 'SYSTIMESTAMP');
  assert.deepEqual(options.where, { parametersId: 1 });

  mock.restoreAll();
  stubModel(SimulationParameter, { findOne: null });
  assert.equal(await params.get(), null);
});
