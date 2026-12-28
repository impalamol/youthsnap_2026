import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register, yearsAgo } from './helpers.ts';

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

test('posts carry the author’s gender for the heart, but a teen’s only to followers', async () => {
  const [viewer, adult, teen] = [await register('Vina'), await register('Omkar'), await register('Tara', yearsAgo(15))];
  const seen: (string | null)[] = [];
  for (const [u, gender] of [[adult, 'male'], [teen, 'female']] as const) {
    await call('PATCH', '/users/me', { gender, isPrivate: false }, u.token);
    const { id } = (await call('POST', '/posts', { kind: 'text', body: 'Hi' }, u.token)).body.post;
    const look = async () => (await call('GET', `/posts/${id}`, undefined, viewer.token)).body.post.authorGender;
    seen.push(await look());
    await call('POST', `/users/${u.snapname}/follow`, {}, viewer.token);
    seen.push(await look());
  }
  assert.deepEqual(seen, ['male', 'male', null, 'female']);
});
