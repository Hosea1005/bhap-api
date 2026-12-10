import test from 'node:test';
import assert from 'node:assert/strict';

import DashboardService from '../../src/services/dashboardService.js';

test('ringkasan dashboard meneruskan periode dan menyebutkannya di hasil', async () => {
  const seen = [];
  const service = new DashboardService({
    dashboard: { summary: async (period) => (seen.push(period), { approved: 1 }) },
  });

  const filtered = await service.getDashboardSummary({ from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(filtered.period, { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual((await service.getDashboardSummary()).period, { from: null, to: null });
  assert.deepEqual(seen[0], { from: '2026-12-01', to: '2026-12-31', branchesId: undefined });
});
