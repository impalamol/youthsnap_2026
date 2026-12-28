import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const start = (u: User, extra: object = {}) => call('POST', '/discussions', { kind: 'general', topic: 'Best street food', ...extra }, u.token);
const open = async (id: number, u: User) => (await call('GET', `/discussions/${id}`, undefined, u.token)).status;
const listed = async (id: number, u: User) =>
  (await call('GET', '/discussions', undefined, u.token)).body.discussions.some((d: { id: number }) => d.id === id);

test('an invited person can open a followers-only discussion', async () => {
  const [a, b, c] = [await register('Asha'), await register('Bina'), await register('Chitra')];
  const id = (await start(a, { visibility: 'followers', category: 'Region', categoryDetail: 'Goa' })).body.discussion.id;
  assert.equal(await open(id, b), 404);
  const invite = (u: User, invite: string[]) => call('POST', `/discussions/${id}/invites`, { invite }, u.token);
  assert.equal((await invite(a, [])).status, 400);
  const res = await invite(a, [b.snapname]);
  assert.deepEqual([res.status, res.body.discussion.invited, res.body.discussion.categoryDetail], [200, 1, 'Goa']);
  assert.equal(await open(id, b), 200);
  assert.equal(await listed(id, b), true);
  assert.equal(await open(id, c), 404);
  assert.equal((await invite(b, [c.snapname])).status, 403);
  await invite(a, [b.snapname]); // again: no second notification
  const notes = (await call('GET', '/notifications', undefined, b.token)).body.notifications;
  assert.deepEqual(notes.map((n: { type: string }) => n.type), ['discussion_invite']);
});

test('age groups, teen safety and blocks hold for discussions and invites', async () => {
  const [a, b, teen, older] = [await register('Asha'), await register('Bina'), await register('Teen', yearsAgo(15)), await register('Older', yearsAgo(40))];
  const id = (await start(a, { category: 'Age Group', ageGroup: '18-25' })).body.discussion.id;
  assert.deepEqual([await open(id, b), await open(id, teen), await open(id, older)], [200, 404, 404]);
  assert.equal(await listed(id, teen), false);
  const refused = await start(a, { ageGroup: '18-25', invite: [older.snapname] });
  assert.equal(refused.status, 400);
  assert.equal((await start(a, { invite: [teen.snapname] })).status, 400); // the teen doesn't follow this adult
  assert.equal((await start(a, { invite: [a.snapname] })).status, 400);

  const [mine, theirs] = [(await start(a)).body.discussion.id, (await start(b)).body.discussion.id];
  await call('POST', `/discussions/${theirs}/replies`, { body: 'Vada pav' }, a.token);
  await call('POST', `/users/${a.snapname}/block`, {}, b.token);
  assert.deepEqual([await open(mine, b), await open(theirs, a)], [404, 404]);
  assert.equal((await call('POST', `/discussions/${theirs}/replies`, { body: 'again' }, a.token)).status, 404);
  assert.equal((await call('GET', `/discussions/${theirs}`, undefined, b.token)).body.replies.length, 0);
});

test('last viewed posts are private, newest first, and can be cleared', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const ids: number[] = [];
  for (let i = 0; i < 52; i++) ids.push((await call('POST', '/posts', { kind: 'text', body: `post ${i}` }, a.token)).body.post.id);
  const history = async (u: User) => (await call('GET', '/posts/history', undefined, u.token)).body.posts.map((p: { id: number }) => p.id);
  assert.equal((await call('POST', '/posts/history', { ids: [ids[2], ids[0], 999999] }, b.token)).status, 204);
  assert.deepEqual(await history(b), [ids[0], ids[2]]);
  await new Promise((r) => setTimeout(r, 5));
  await call('POST', `/posts/${ids[2]}/view`, {}, b.token);
  assert.deepEqual(await history(b), [ids[2], ids[0]]);
  assert.deepEqual(await history(a), []);
  await new Promise((r) => setTimeout(r, 5));
  await call('POST', '/posts/history', { ids: ids.slice(3) }, b.token);
  const kept = await history(b);
  assert.deepEqual([kept.length, kept[0]], [50, ids[51]]);

  await call('PATCH', '/users/me', { isPrivate: true }, a.token);
  assert.deepEqual(await history(b), []);
  await call('PATCH', '/users/me', { isPrivate: false }, a.token);
  assert.equal((await call('DELETE', '/posts/history', undefined, b.token)).status, 204);
  assert.deepEqual(await history(b), []);
});
