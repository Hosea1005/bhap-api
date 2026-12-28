import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';

import FirebaseCustomTokenSigner, {
  FIREBASE_CUSTOM_TOKEN_AUDIENCE,
} from '../../src/integrations/firebase/FirebaseCustomTokenSigner.js';
import FirebaseSessionService from '../../src/services/firebaseSessionService.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ACCOUNT = {
  client_email: 'svc@proyek.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
};
const NOW = Date.UTC(2026, 11, 28, 1, 0, 0);

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

test('custom token: RS256 sah dengan klaim yang diminta Firebase Auth', () => {
  const signer = new FirebaseCustomTokenSigner(ACCOUNT, { now: () => NOW });
  const token = signer.sign({ uid: 'local_7', claims: { bhapUserId: '7' } });
  const [header, body, signature] = token.split('.');

  assert.deepEqual(decode(header), { alg: 'RS256', typ: 'JWT' });
  const iat = NOW / 1000;
  assert.deepEqual(decode(body), {
    iss: ACCOUNT.client_email,
    sub: ACCOUNT.client_email,
    aud: FIREBASE_CUSTOM_TOKEN_AUDIENCE,
    iat,
    exp: iat + 3600,
    uid: 'local_7',
    claims: { bhapUserId: '7' },
  });
  const valid = createVerify('RSA-SHA256')
    .update(`${header}.${body}`)
    .verify(publicKey, signature, 'base64url');
  assert.equal(valid, true);
});

test('custom token: uid kosong atau > 128 karakter ditolak; service account wajib lengkap', () => {
  const signer = new FirebaseCustomTokenSigner(ACCOUNT);
  assert.throws(() => signer.sign({ uid: '' }), /uid Firebase/);
  assert.throws(() => signer.sign({ uid: 'x'.repeat(129) }), /uid Firebase/);
  assert.equal(decode(signer.sign({ uid: 'a' }).split('.')[1]).claims, undefined);
  assert.throws(() => new FirebaseCustomTokenSigner({ client_email: 'a@b' }), /private_key/);
});

test('sesi Firebase: uid = awalan_idAkun, claim bhapUserId dari akun (bukan dari request)', async () => {
  const calls = [];
  const service = new FirebaseSessionService({
    signer: { sign: (input) => { calls.push(input); return 'jwt'; } },
    uidPrefix: 'prod',
  });
  const result = await service.createCustomToken({ actor: { appUsersId: 42 } });
  assert.deepEqual(result, { token: 'jwt', uid: 'prod_42' });
  assert.deepEqual(calls, [{ uid: 'prod_42', claims: { bhapUserId: '42' } }]);
});

test('sesi Firebase: tanpa service account atau tanpa awalan -> SERVICE_UNAVAILABLE', async () => {
  const signer = { sign: () => 'jwt' };
  for (const deps of [{ signer: null, uidPrefix: 'prod' }, { signer, uidPrefix: null }]) {
    await assert.rejects(
      new FirebaseSessionService(deps).createCustomToken({ actor: { appUsersId: 1 } }),
      { code: 'SERVICE_UNAVAILABLE' }
    );
  }
});
