import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register, yearsAgo } from './helpers.ts';

const shop = { type: 'business', category: 'Clothing shop', email: 'shop@example.com', phone: '+91 98765 43210', website: 'https://example.com' };

test('a professional account shows its category and contacts and has a dashboard', async () => {
  const [a, b] = [await register('Asha'), await register('Bala')];
  const save = (change: object = {}) => call('PUT', '/users/me/professional', { ...shop, ...change }, a.token);
  assert.equal((await call('GET', '/insights/dashboard', undefined, a.token)).status, 403);
  for (const bad of [{ category: '' }, { type: 'shop' }, { email: 'x' }, { phone: 'call me' }, { website: 'javascript:alert(1)' }]) {
    assert.equal((await save(bad)).status, 400, JSON.stringify(bad));
  }
  assert.deepEqual((await save()).body.user.professional, shop);
  assert.deepEqual((await call('GET', `/users/${a.snapname}`, undefined, b.token)).body.user.professional, shop);
  assert.equal((await call('PATCH', '/users/me', { isPrivate: true }, a.token)).status, 400);

  const { post } = (await call('POST', '/posts', { kind: 'text', body: 'New shirts' }, a.token)).body;
  await call('POST', `/posts/${post.id}/view`, undefined, b.token);
  await call('POST', `/posts/${post.id}/view`, undefined, a.token);
  await call('POST', `/posts/${post.id}/react`, { value: 1 }, b.token);
  await call('POST', `/users/${a.snapname}/follow`, undefined, b.token);
  const d = (await call('GET', '/insights/dashboard', undefined, a.token)).body;
  assert.deepEqual([d.reached, d.followers, d.likes], [{ now: 1, before: 0 }, { now: 1, before: 0 }, { now: 1, before: 0 }]);
  assert.deepEqual([d.fromFollowers, d.fromOthers, d.bestHour], [1, 0, null]);
  assert.deepEqual([d.kinds[0].kind, d.kinds[0].posts, d.kinds[0].likes], ['text', 1, 1]);

  assert.equal((await call('DELETE', '/users/me/professional', undefined, a.token)).body.user.professional, null);
  assert.equal((await call('GET', `/users/${a.snapname}`, undefined, b.token)).body.user.professional, null);
});

test('teens and private accounts cannot turn professional', async () => {
  const teen = await register('Teen', yearsAgo(15));
  assert.equal((await call('PUT', '/users/me/professional', shop, teen.token)).status, 403);
  const adult = await register('Adult');
  await call('PATCH', '/users/me', { isPrivate: true }, adult.token);
  assert.equal((await call('PUT', '/users/me/professional', shop, adult.token)).status, 400);
});

test('people are told when they are mentioned, unless they do not want it', async () => {
  const [a, b, c] = [await register('Anil'), await register('Bina'), await register('Chitra')];
  const mentions = async (token: string) =>
    (await call('GET', '/notifications', undefined, token)).body.notifications.filter((n: { type: string }) => n.type === 'mention').length;
  await call('PATCH', '/users/me', { tagPermission: 'nobody' }, c.token);
  const text = `Hi @${b.snapname}. And @${b.snapname}, @${c.snapname} @nobody.here`;
  const { post } = (await call('POST', '/posts', { kind: 'text', body: text }, a.token)).body;
  assert.deepEqual([await mentions(b.token), await mentions(c.token)], [1, 0]);

  // A private comment stays between two people.
  await call('POST', `/posts/${post.id}/comments`, { body: `@${b.snapname} look`, isPrivate: true }, c.token);
  assert.equal(await mentions(b.token), 1);
  await call('POST', `/posts/${post.id}/comments`, { body: `@${b.snapname} look` }, c.token);
  assert.equal(await mentions(b.token), 2);

  // Someone who can't see the post isn't told about it.
  await call('PATCH', '/users/me', { isPrivate: true }, a.token);
  await call('POST', '/posts', { kind: 'text', body: `Secret for @${b.snapname}` }, a.token);
  assert.equal(await mentions(b.token), 2);
});
