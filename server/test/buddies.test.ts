import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const add = (a: User, b: User) => call('POST', `/buddies/${b.snapname}`, {}, a.token);
const remove = (a: User, b: User) => call('DELETE', `/buddies/${b.snapname}`, undefined, a.token);
const state = async (a: User, b: User) => (await call('GET', `/users/${b.snapname}`, undefined, a.token)).body.user.buddy;
const notes = async (u: User) =>
  (await call('GET', '/notifications', undefined, u.token)).body.notifications.map((n: { type: string }) => n.type);

test('both people have to say yes to be Best Buddies', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  assert.equal((await add(a, b)).body.state, 'sent');
  assert.equal((await add(a, b)).body.state, 'sent'); // asking twice can't accept for the other person
  assert.deepEqual([await state(a, b), await state(b, a)], ['sent', 'received']);
  assert.deepEqual(await notes(b), ['buddy_request']);
  assert.equal((await add(b, a)).body.state, 'buddies');
  assert.deepEqual(await notes(a), ['buddy_accepted']);
  assert.deepEqual((await call('GET', '/buddies', undefined, a.token)).body.buddies.map((u: { snapname: string }) => u.snapname), [b.snapname]);
  await remove(b, a);
  assert.deepEqual([await state(a, b), await state(b, a)], ['none', 'none']);
});

test('requests follow blocks and teen safety, and a block ends the friendship', async () => {
  const [a, b, teen] = [await register('Asha'), await register('Bina'), await register('Teen', yearsAgo(15))];
  assert.equal((await add(a, teen)).status, 403);
  assert.equal((await add(a, a)).status, 403);
  await add(a, b);
  await add(b, a);
  await call('POST', `/users/${a.snapname}/block`, {}, b.token);
  assert.equal((await call('GET', '/buddies', undefined, a.token)).body.buddies.length, 0);
  assert.equal((await add(a, b)).status, 403);
});

test('a new photo is told to followers, only Best Buddies, or nobody', async () => {
  const [a, fan, pal] = [await register('Asha'), await register('Fan'), await register('Pal')];
  for (const u of [fan, pal]) await call('POST', `/users/${a.snapname}/follow`, {}, u.token);
  await add(a, pal);
  await add(pal, a);
  const count = async (u: User) => (await notes(u)).filter((x: string) => x === 'photo_update').length;
  const save = (body: object) => call('PATCH', '/users/me', body, a.token);
  await save({ avatarUrl: '/uploads/1.jpg' });
  assert.deepEqual([await count(fan), await count(pal)], [0, 0]);
  await save({ avatarUrl: '/uploads/2.jpg', photoNotice: 'buddies' });
  assert.deepEqual([await count(fan), await count(pal)], [0, 1]);
  await save({ coverUrls: ['/uploads/3.jpg'], photoNotice: 'followers' });
  assert.deepEqual([await count(fan), await count(pal)], [1, 1]);
  // Nothing new: the same photos again, or taking one away.
  await save({ avatarUrl: '/uploads/2.jpg', coverUrls: [], photoNotice: 'followers' });
  assert.deepEqual([await count(fan), await count(pal)], [1, 1]);
  await save({ coverUrls: ['/uploads/4.jpg'], photoNotice: 'followers' });
  assert.deepEqual([await count(fan), await count(pal)], [1, 1]); // replaces the older one
});
