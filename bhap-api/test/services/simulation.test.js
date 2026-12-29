import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import SimulationService from '../../src/services/simulationService.js';
import SimulationParameterService, { staticParameters, toPublicParameters } from '../../src/services/simulationParameterService.js';
import { loadActiveRate, isEffective } from '../../src/services/shared/loadActiveRate.js';
import { assertTenorRange } from '../../src/services/shared/assertTenorRange.js';
import * as annuity from '../../src/rules/annuity.js';
import { DEFAULT_SIMULATION_PARAMETERS } from '../../src/constants.js';
import { BusinessRuleError, NotFoundError, ValidationError } from '../../src/errors/index.js';

const RATE = { ratesId: 1, rateName: 'Fix 3 th', interestRate: 7.5, isActive: true, effectiveDate: '2026-01-01', minTenorMonths: 12, maxTenorMonths: 360 };

function service({ rate = RATE, property = { propertiesId: 3, price: '850000000' }, removed = 1, parameters, dsrLimitPercent } = {}) {
  const simulations = {
    create: mock.fn(async (data) => ({ simulationsId: 9, appUsersId: data.appUsersId, createdAt: '2026-12-29T00:00:00.000Z' })),
    listByUser: mock.fn(async () => ({ items: [], total: 0 })),
    remove: mock.fn(async () => removed),
  };
  const deps = {
    rates: { findById: mock.fn(async () => rate) },
    simulations,
    properties: { findById: mock.fn(async () => property) },
    parameters,
    dsrLimitPercent,
  };
  return { svc: new SimulationService(deps), ...deps };
}

// ---- loadActiveRate / assertTenorRange ----------------------------------------------

test('loadActiveRate: tidak ada, nonaktif, belum berlaku, tenor di luar rentang', async () => {
  const rates = (rate) => ({ findById: async () => rate });
  await assert.rejects(loadActiveRate(rates(null), 1, 120), NotFoundError);
  await assert.rejects(loadActiveRate(rates({ ...RATE, isActive: false }), 1, 120), /sudah tidak ditawarkan/);
  await assert.rejects(loadActiveRate(rates({ ...RATE, effectiveDate: '2999-01-01' }), 1, 120),
    (e) => e instanceof BusinessRuleError && e.details.effectiveDate === '2999-01-01');
  await assert.rejects(loadActiveRate(rates(RATE), 1, 6), /harus antara 12 dan 360 bulan/);
  await assert.rejects(loadActiveRate(rates(RATE), 1, 400), BusinessRuleError);
  const open = { ...RATE, effectiveDate: null };
  assert.equal(await loadActiveRate(rates(open), 1, 120), open, 'tanpa tanggal berlaku = langsung berlaku');
});

test('isEffective: dibandingkan dengan tanggal WIB hari ini', () => {
  const now = new Date('2026-12-31T18:00:00Z'); // sudah 1 Jan 2027 di WIB
  assert.equal(isEffective({ effectiveDate: '2027-01-01' }, now), true);
  assert.equal(isEffective({ effectiveDate: '2027-01-02' }, now), false);
  assert.equal(isEffective({}), true);
});

test('assertTenorRange: maks < min ditolak (angka dari string juga)', () => {
  assert.doesNotThrow(() => assertTenorRange(12, 12));
  assert.throws(() => assertTenorRange('120', '60'), (e) => e instanceof BusinessRuleError && e.details.minTenorMonths === '120');
});

// ---- SimulationService --------------------------------------------------------------

test('simulasi cicilan: harga dari properti, DSR dihitung bila ada penghasilan', async () => {
  const { svc, properties } = service();
  const result = await svc.calculateInstallment({ propertiesId: 3, propertyPrice: 1, dpPercentage: 20, tenorMonths: 240, ratesId: 1, monthlyIncome: 30_000_000, existingInstallment: 1_000_000 });
  const expected = annuity.simulate({ propertyPrice: 850_000_000, dpPercentage: 20, tenorMonths: 240, annualRatePercent: 7.5 });
  assert.equal(result.propertyPrice, 850_000_000, 'harga katalog menang atas harga kiriman klien');
  assert.equal(result.monthlyInstallment, expected.monthlyInstallment);
  assert.equal(result.interestRate, 7.5);
  assert.equal(result.dsrLimitPercent, 40);
  assert.equal(typeof result.dsrPercent, 'number');
  assert.equal(result.withinLimit, result.dsrPercent <= 40);
  assert.equal(properties.findById.mock.callCount(), 1);
});

test('simulasi cicilan: tanpa properti/penghasilan; DP di luar rentang; properti hilang', async () => {
  const { svc, properties } = service();
  const result = await svc.calculateInstallment({ propertyPrice: 500_000_000, dpPercentage: 10, tenorMonths: 120, ratesId: 1 });
  assert.equal(result.propertyPrice, 500_000_000);
  assert.equal('dsrPercent' in result, false);
  assert.equal(properties.findById.mock.callCount(), 0);

  await assert.rejects(svc.calculateInstallment({ propertyPrice: 1, dpPercentage: 5, tenorMonths: 120, ratesId: 1 }),
    (e) => e instanceof ValidationError && e.details[0].field === 'dpPercentage' && /DP harus 10–90%/.test(e.message));
  await assert.rejects(svc.calculateInstallment({ propertyPrice: 1, dpPercentage: 95, tenorMonths: 120, ratesId: 1 }), ValidationError);

  const missing = service({ property: null }).svc;
  await assert.rejects(missing.calculateInstallment({ propertiesId: 404, dpPercentage: 20, tenorMonths: 120, ratesId: 1 }), /Properti tidak ditemukan/);
});

test('aturan produk bunga dipetakan ke ValidationError per field; error lain diteruskan', async () => {
  const tenor = service().svc;
  await assert.rejects(tenor.calculateInstallment({ propertyPrice: 1e9, dpPercentage: 20, tenorMonths: 6, ratesId: 1 }),
    (e) => e instanceof ValidationError && e.details[0].field === 'tenorMonths');
  const inactive = service({ rate: { ...RATE, isActive: false } }).svc;
  await assert.rejects(inactive.calculateAffordability({ monthlyIncome: 1e7, tenorMonths: 120, ratesId: 1, dpPercentage: 20 }),
    (e) => e instanceof ValidationError && e.details[0].field === 'ratesId');
  const missing = service({ rate: null }).svc;
  await assert.rejects(missing.calculateInstallment({ propertyPrice: 1e9, dpPercentage: 20, tenorMonths: 120, ratesId: 99 }), NotFoundError);
});

test('simulasi kemampuan: batas cicilan dari DSR; tidak eligible bila cicilan lain sudah penuh', async () => {
  const { svc } = service({ dsrLimitPercent: 35 });
  const ok = await svc.calculateAffordability({ monthlyIncome: 20_000_000, tenorMonths: 240, ratesId: 1, dpPercentage: 20 });
  assert.equal(ok.maxMonthlyInstallment, 7_000_000);
  assert.equal(ok.dsrLimit, 35);
  assert.equal(ok.currentDsr, 0);
  assert.equal(ok.eligible, true);
  assert.ok(ok.maxPropertyPrice > ok.maxLoanAmount);

  const full = await svc.calculateAffordability({ monthlyIncome: 10_000_000, existingInstallment: 4_000_000, tenorMonths: 240, ratesId: 1, dpPercentage: 20 });
  assert.equal(full.currentDsr, 40);
  assert.equal(full.eligible, false);
});

test('simpan simulasi cicilan dan kemampuan', async () => {
  const { svc, simulations, properties } = service();
  const saved = await svc.saveSimulation({ appUsersId: 7, simulationType: 'INSTALLMENT', propertiesId: 3, dpPercentage: 20, tenorMonths: 240, ratesId: 1, monthlyIncome: 30_000_000 });
  assert.equal(saved.simulationsId, 9);
  assert.equal(saved.appUsersId, 7);
  const [installment] = simulations.create.mock.calls[0].arguments;
  assert.equal(installment.propertyPrice, 850_000_000);
  assert.equal(installment.maxAffordablePrice, null);
  assert.equal(installment.existingInstallment, null);
  assert.equal(installment.monthlyInstallment, saved.result.monthlyInstallment);

  simulations.create = mock.fn(async () => ({ simulationsId: 10, createdAt: 'x' }));
  const afford = await svc.saveSimulation({ appUsersId: 7, simulationType: 'AFFORDABILITY', propertiesId: 3, monthlyIncome: 20_000_000, existingInstallment: 0, dpPercentage: 20, tenorMonths: 240, ratesId: 1 });
  assert.equal(afford.appUsersId, 7, 'repository tanpa appUsersId -> pakai milik pemanggil');
  const [row] = simulations.create.mock.calls[0].arguments;
  assert.equal(row.propertiesId, 3);
  assert.equal(row.maxAffordablePrice, afford.result.maxPropertyPrice);
  assert.equal(row.monthlyInstallment, afford.result.maxMonthlyInstallment);
  assert.equal(properties.findById.mock.callCount(), 2, 'properti terkait divalidasi ada');

  await svc.saveSimulation({ simulationType: 'AFFORDABILITY', monthlyIncome: 20_000_000, dpPercentage: 20, tenorMonths: 240, ratesId: 1 });
  assert.equal(simulations.create.mock.calls[1].arguments[0].propertiesId, null);
  assert.equal(properties.findById.mock.callCount(), 2);
});

test('daftar dan hapus simulasi milik sendiri', async () => {
  const { svc, simulations } = service();
  await svc.listMySimulations({ appUsersId: 7, simulationType: 'INSTALLMENT', page: { page: 1 } });
  assert.deepEqual(simulations.listByUser.mock.calls[0].arguments, [7, { simulationType: 'INSTALLMENT' }, { page: 1 }]);
  await svc.deleteMySimulation({ appUsersId: 7, id: 9 });
  assert.deepEqual(simulations.remove.mock.calls[0].arguments, [9, 7]);
  await assert.rejects(service({ removed: 0 }).svc.deleteMySimulation({ appUsersId: 7, id: 404 }), /Simulasi tidak ditemukan/);
});

// ---- SimulationParameterService -----------------------------------------------------

function paramService({ row = null, rate = RATE, withRates = true, withAudit = true } = {}) {
  let clock = 1_000;
  const parameters = { get: mock.fn(async () => row), update: mock.fn(async () => {}) };
  const auditLogs = withAudit ? { createMany: mock.fn(async () => {}) } : undefined;
  const unitOfWork = { run: mock.fn(async (work) => work({ id: 'tx' })) };
  const svc = new SimulationParameterService({
    parameters, auditLogs, rates: withRates ? { findById: async () => rate } : undefined, unitOfWork,
    cacheMs: 100, now: () => clock,
  });
  return { svc, parameters, auditLogs, unitOfWork, tick: (ms) => { clock += ms; } };
}

test('parameter: default + nilai DB (null diabaikan), di-cache sementara', async () => {
  const { svc, parameters, tick } = paramService({ row: { dsrLimitPercent: 35, dpMinPercent: null, updatedAt: 'kemarin' } });
  const value = await svc.get();
  assert.equal(value.dsrLimitPercent, 35);
  assert.equal(value.dpMinPercent, 10);
  assert.equal(value.updatedAt, 'kemarin');
  await svc.get();
  assert.equal(parameters.get.mock.callCount(), 1);
  tick(100);
  await svc.get();
  assert.equal(parameters.get.mock.callCount(), 2);

  const publicView = await paramService().svc.getSimulationParameters();
  assert.deepEqual(publicView.previewAssumption, { dpPercent: 20, tenorMonths: 240, ratesId: 1 });
  assert.equal(publicView.updatedAt, null);
  assert.equal('previewDpPercent' in publicView, false);
});

test('parameter: perubahan disimpan dan diaudit dengan nama field publik; cache dibuang', async () => {
  const { svc, parameters, auditLogs, unitOfWork } = paramService();
  const result = await svc.updateSimulationParameters({
    actor: { appUsersId: 2 },
    changes: { dsrLimitPercent: 35, dpMinPercent: 10, previewAssumption: { tenorMonths: 180, ratesId: 2 } },
    reason: 'Kebijakan baru',
  });
  assert.equal(unitOfWork.run.mock.callCount(), 1);
  assert.deepEqual(parameters.update.mock.calls[0].arguments.slice(0, 2), [{ dsrLimitPercent: 35, previewTenorMonths: 180, previewRatesId: 2 }, 2]);
  const [entries, meta] = auditLogs.createMany.mock.calls[0].arguments;
  assert.deepEqual(entries.map((e) => e.field), ['dsrLimitPercent', 'previewAssumption.tenorMonths', 'previewAssumption.ratesId']);
  assert.deepEqual(entries[0], { entityType: 'SIMULATION_PARAMETER', entityId: 1, field: 'dsrLimitPercent', oldValue: 40, newValue: 35 });
  assert.deepEqual(meta, { changedBy: 2, reason: 'Kebijakan baru' });
  assert.equal(svc.cache?.value.dsrLimitPercent, 40, 'cache diisi ulang dari DB setelah update');
  assert.equal(result.dsrLimitPercent, 40);
});

test('parameter: tidak ada yang berubah -> tanpa transaksi; tanpa audit/rates tetap jalan', async () => {
  const same = paramService();
  await same.svc.updateSimulationParameters({ actor: { appUsersId: 2 }, changes: { dsrLimitPercent: '40' } });
  assert.equal(same.unitOfWork.run.mock.callCount(), 0);

  const bare = paramService({ withRates: false, withAudit: false });
  await bare.svc.updateSimulationParameters({ actor: { appUsersId: 2 }, changes: { previewAssumption: { ratesId: 99, dpPercent: 30 } } });
  assert.equal(bare.parameters.update.mock.callCount(), 1);

  const empty = paramService();
  await empty.svc.updateSimulationParameters({ actor: { appUsersId: 2 } });
  assert.equal(empty.unitOfWork.run.mock.callCount(), 0);
});

test('parameter: validasi rentang DP, tenor, DP pratinjau, dan produk bunga pratinjau', async () => {
  const { svc } = paramService();
  const actor = { appUsersId: 2 };
  await assert.rejects(svc.updateSimulationParameters({ actor, changes: { dpMinPercent: 90 } }),
    (e) => e instanceof ValidationError && e.details[0].field === 'dpMinPercent');
  await assert.rejects(svc.updateSimulationParameters({ actor, changes: { tenorMinMonths: 400 } }),
    (e) => e instanceof ValidationError && e.details[0].field === 'tenorMinMonths');
  await assert.rejects(svc.updateSimulationParameters({ actor, changes: { previewAssumption: { dpPercent: 5 } } }), BusinessRuleError);
  await assert.rejects(svc.updateSimulationParameters({ actor, changes: { dpMaxPercent: 15 } }), /DP pratinjau/);
  await assert.rejects(paramService({ rate: null }).svc.updateSimulationParameters({ actor, changes: { previewAssumption: { ratesId: 404 } } }), NotFoundError);
});

test('staticParameters dan toPublicParameters', async () => {
  assert.equal((await staticParameters().get()).dsrLimitPercent, DEFAULT_SIMULATION_PARAMETERS.dsrLimitPercent);
  assert.equal((await staticParameters({ dsrLimitPercent: 30 }).get()).dsrLimitPercent, 30);
  assert.equal(toPublicParameters({ ...DEFAULT_SIMULATION_PARAMETERS, updatedAt: null }).previewAssumption.ratesId, 1);
});

test('simpan simulasi cicilan tanpa penghasilan: kolom penghasilan null', async () => {
  const { svc, simulations } = service();
  await svc.saveSimulation({ appUsersId: 7, simulationType: 'INSTALLMENT', propertyPrice: 500_000_000, dpPercentage: 20, tenorMonths: 120, ratesId: 1 });
  assert.equal(simulations.create.mock.calls[0].arguments[0].monthlyIncome, null);
  assert.equal(simulations.create.mock.calls[0].arguments[0].propertiesId, null);
});
