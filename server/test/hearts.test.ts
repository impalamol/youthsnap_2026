import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

test('follow hearts: only the gender of people I follow, and only while I follow them', async () => {
  const [a, b, c] = [await register('Asha'), await register('Bina'), await register('Chetan')];
  const hearts = async (u: { token: string }) => (await call('GET', '/users/me/hearts', undefined, u.token)).body.hearts;
  assert.equal((await call('PATCH', '/users/me', { gender: 'girl' }, b.token)).status, 400);
  assert.equal((await call('PATCH', '/users/me', { gender: 'female' }, b.token)).body.user.gender, 'female');
  assert.deepEqual(await hearts(a), {});
  for (const u of [b, c]) await call('POST', `/users/${u.snapname}/follow`, {}, a.token);
  assert.deepEqual(await hearts(a), { [b.snapname]: 'female', [c.snapname]: null });
  assert.deepEqual(await hearts(b), {});
  assert.equal('gender' in (await call('GET', `/users/${b.snapname}`, undefined, c.token)).body.user, false);
  assert.equal((await call('PATCH', '/users/me', { gender: null }, b.token)).body.user.gender, null);
  await call('DELETE', `/users/${b.snapname}/follow`, undefined, a.token);
  assert.deepEqual(await hearts(a), { [c.snapname]: null });
});
