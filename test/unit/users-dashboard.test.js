'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { CreateUser, ChangeUserRole } = require('../../src/application/use-cases/users');
const { GetDashboardSummary } = require('../../src/application/use-cases/dashboard');

function roleFakes({ role = 'STAFF', applications = 0 } = {}) {
  const changes = [];
  return {
    changes,
    users: {
      findById: async (id) => ({ appUsersId: id, role }),
      updateRole: async (id, next) => changes.push(`${id}:${next}`),
    },
    applications: { search: async () => ({ items: [], total: applications }) },
  };
}

const change = (deps, role, targetId = 5) =>
  new ChangeUserRole(deps).execute({ actorId: 1, targetId, role });

test('admin bisa mengubah peran staff', async () => {
  const deps = roleFakes();
  await change(deps, 'ADMIN');
  assert.deepEqual(deps.changes, ['5:ADMIN']);
});

test('admin tidak bisa mengubah perannya sendiri', async () => {
  const deps = roleFakes({ role: 'ADMIN' });
  await assert.rejects(change(deps, 'STAFF', 1), { code: 'BUSINESS_RULE_VIOLATED' });
  assert.deepEqual(deps.changes, []);
});

test('nasabah yang punya pengajuan tidak bisa dinaikkan perannya', async () => {
  const deps = roleFakes({ role: 'NASABAH', applications: 1 });
  await assert.rejects(change(deps, 'STAFF'), { code: 'BUSINESS_RULE_VIOLATED' });
  assert.deepEqual(deps.changes, []);

  const fresh = roleFakes({ role: 'NASABAH' });
  await change(fresh, 'STAFF');
  assert.deepEqual(fresh.changes, ['5:STAFF']);
});

test('akun buatan admin menyimpan hash, bukan password asli', async () => {
  let saved;
  const useCase = new CreateUser({
    users: { findByEmail: async () => null, create: async (data) => (saved = data) },
    passwordHasher: { hash: async () => 'hash' },
  });
  await useCase.execute({
    name: 'Staf Baru',
    email: ' Staf@Example.com ',
    password: 'rahasia123',
    role: 'STAFF',
  });
  assert.equal(saved.email, 'staf@example.com');
  assert.equal(saved.passwordHash, 'hash');
  assert.equal(saved.role, 'STAFF');
  assert.equal('password' in saved, false);
});

test('akun buatan admin menolak email yang sudah dipakai', async () => {
  const useCase = new CreateUser({
    users: { findByEmail: async () => ({}) },
    passwordHasher: {},
  });
  await assert.rejects(useCase.execute({ email: 'a@b.com' }), { code: 'DUPLICATE' });
});

test('ringkasan dashboard meneruskan periode dan menyebutkannya di hasil', async () => {
  const seen = [];
  const useCase = new GetDashboardSummary({
    dashboard: { summary: async (period) => (seen.push(period), { approved: 1 }) },
  });

  const filtered = await useCase.execute({ from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(filtered.period, { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual((await useCase.execute()).period, { from: null, to: null });
  assert.deepEqual(seen[0], { from: '2026-12-01', to: '2026-12-31' });
});
