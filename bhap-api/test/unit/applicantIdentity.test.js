import test from 'node:test';
import assert from 'node:assert/strict';

import ApplicationService from '../../src/services/applicationService.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';

const identity = { ktp: { nik: '3171234567890001' }, npwp: null };

async function detail(role, findIdentity) {
  const reads = [];
  const service = new ApplicationService({
    applications: {
      findDetailById: async () => ({
        application: new Application({ applicationsId: 1, appUsersId: 7, propertiesId: 3, branchesId: 1 }),
        applicant: { appUsersId: 7, name: 'Andi' },
      }),
    },
    documents: { listByApplication: async () => [] },
    scores: { findLatestByApplication: async () => null },
    simulations: { listByUser: async () => ({ items: [] }) },
    identities: {
      findByUserId: async (id) => {
        reads.push(id);
        return findIdentity ? findIdentity() : identity;
      },
    },
  });
  const actor = new User({ appUsersId: 7, name: 'x', email: 'x@y.z', role, branchesId: role === 'ADMIN' ? null : 1 });
  return { result: await service.getApplicationDetail({ actor, id: 1 }), reads };
}

test('detail pengajuan: STAFF menerima identitas pemohon', async () => {
  const { result, reads } = await detail('STAFF');
  // NIK selalu tersamar, termasuk di identitas untuk STAFF.
  assert.deepEqual(result.applicant, {
    appUsersId: 7,
    name: 'Andi',
    nikMasked: '3171 •••• •••• 0001',
    identity: { ktp: { nik: '3171 •••• •••• 0001' }, npwp: null },
  });
  assert.deepEqual(reads, [7]);
});

test('detail pengajuan: pemilik dan ADMIN tidak menerima identitas', async () => {
  for (const role of ['NASABAH', 'ADMIN']) {
    const { result, reads } = await detail(role);
    assert.equal('identity' in result.applicant, false, role);
    // Dibaca sekali hanya untuk nikMasked.
    assert.equal(result.applicant.nikMasked, '3171 •••• •••• 0001');
    assert.deepEqual(reads, [7]);
  }
});

test('detail pengajuan tetap terbuka bila identitas gagal dibaca', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { result } = await detail('STAFF', () => {
    throw new Error('ORA-00904');
  });
  assert.equal(result.applicant.identity, null);
});
