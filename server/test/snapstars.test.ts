import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankStars } from '../src/snapstars.ts';
import { call, db, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const write = async (u: User) => (await call('POST', '/posts', { kind: 'text', body: 'hello' }, u.token)).body.post.id as number;
const follow = (u: User, who: User) => call('POST', `/users/${who.snapname}/follow`, undefined, u.token);
const stars = async (u: User) => (await call('GET', '/snapstars', undefined, u.token)).body.stars.map((s: { user: { snapname: string } }) => s.user.snapname);
const told = async (u: User) => (await call('GET', '/notifications', undefined, u.token)).body.notifications.filter((n: { type: string }) => n.type === 'snapstar').length;

test('the most followed and active adults with public accounts are SnapStars', async () => {
  const [a, b, c, d, silent, secret, viewer] = await Promise.all(['Asha', 'Bina', 'Chitra', 'Dev', 'Silent', 'Secret', 'Vani'].map((n) => register(n)));
  const teen = await register('Tara', yearsAgo(15));
  await call('PATCH', '/users/me', { isPrivate: false }, teen.token);
  for (const u of [a, b, c, d, silent, secret, teen]) await follow(viewer, u);
  for (const u of [silent, secret, teen]) for (const f of [a, b, c, d]) await follow(f, u); // well followed, but they can't take part
  const posts = [await write(a), await write(b), await write(c), await write(d), await write(secret), await write(teen)];
  await call('PATCH', '/users/me', { isPrivate: true }, secret.token);
  await follow(a, b);
  await follow(c, b);
  await follow(d, b); // b: 4 followers, one point more than c
  for (const u of [b, c]) await call('POST', `/posts/${posts[0]}/react`, { value: 1 }, u.token); // a: 1 follower and 2 likes
  await call('POST', `/posts/${posts[2]}/react`, { value: 1 }, a.token);

  db.prepare("UPDATE users SET created_at = datetime('now', '-8 days')").run();
  const newcomer = await register('Navya');
  for (const f of [a, b, c, d, viewer]) await follow(f, newcomer);
  await write(newcomer); // the most followers of all, but the account is new

  rankStars(db);
  const names = [a, b, c].map((u) => u.snapname);
  assert.deepEqual(await stars(viewer), names);
  assert.deepEqual([await told(a), await told(d)], [1, 0]);
  const profile = async (u: User) => (await call('GET', `/users/${u.snapname}`, undefined, viewer.token)).body.user.isStar;
  assert.deepEqual([await profile(a), await profile(d)], [true, false]);
  assert.equal((await call('GET', `/posts/${posts[0]}`, undefined, viewer.token)).body.post.author.isStar, true);

  // Someone who follows nobody gets them among the suggestions, first.
  const fresh = await register('Nita');
  const users = (await call('GET', '/users/suggestions', undefined, fresh.token)).body.users as { snapname: string; isStar: boolean }[];
  assert.deepEqual(users.slice(0, 3).map((u) => u.snapname).sort(), [...names].sort());
  assert.ok(users.length > 3 && users.slice(3).every((u) => !u.isStar));
  assert.equal(new Set(users.map((u) => u.snapname)).size, users.length);

  // Going private ends it, the next one moves up, and nobody is told twice.
  await call('PATCH', '/users/me', { isPrivate: true }, a.token);
  assert.deepEqual(await stars(viewer), names.slice(1));
  assert.equal(await profile(a), false);
  rankStars(db);
  assert.deepEqual(await stars(viewer), [b, c, d].map((u) => u.snapname));
  await call('PATCH', '/users/me', { isPrivate: false }, a.token);
  rankStars(db);
  assert.equal(await told(a), 1);
  await call('POST', `/users/${viewer.snapname}/block`, undefined, b.token);
  assert.ok(!(await stars(viewer)).includes(b.snapname));
});
