import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base, call, db, register } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const DAY = 24 * 60 * 60_000;

test('a page of posts matches the posts loaded one by one, in a fixed number of queries', async () => {
  const people = [await register('Asha'), await register('Bina'), await register('Chitra'), await register('Dev'), await register('Esha')];
  const [a, b, c] = people;
  for (const u of people.slice(1)) await call('POST', `/users/${u.snapname}/follow`, {}, a.token);
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id;
  const ids: number[] = [];
  for (let i = 0; i < 20; i++) {
    const author = people[i % 3];
    const photos = [1, 2].map((n) => ({ url: `/uploads/${i}-${n}.jpg`, aspect: n }));
    const tags = i % 4 === 0 ? [{ snapname: people[3].snapname, isPrivate: i % 8 === 0 }] : [];
    const body = i % 2 ? { kind: 'text', body: `post ${i}`, tags, controls: { dislike: true } } : { kind: 'photo', photos, tags };
    const id = (await call('POST', '/posts', body, author.token)).body.post.id;
    ids.push(id);
    for (const [n, u] of people.entries()) {
      if ((i + n) % 3 === 0) await call('POST', `/posts/${id}/react`, { value: i % 2 && n === 4 ? -1 : 1 }, u.token);
      if ((i + n) % 5 === 0) await call('POST', `/posts/${id}/comments`, { body: 'nice', isPrivate: n % 2 === 0 }, u.token);
    }
    if (i % 6 === 0) await call('PUT', `/posts/${id}/save`, { category: `list ${i}` }, a.token);
    if (i % 5 === 0) await call('POST', `/messages/${chat}`, { postId: id }, a.token);
  }
  const feed = async (u: User) => (await call('GET', '/posts/feed?scope=discover', undefined, u.token)).body.posts;
  for (const viewer of [a, b, c]) {
    const page = await feed(viewer);
    assert.deepEqual(page.map((p: { id: number }) => p.id), [...ids].reverse());
    for (const p of page) assert.deepEqual(p, (await call('GET', `/posts/${p.id}`, undefined, viewer.token)).body.post);
  }
  const page = await feed(a);
  assert.equal(page.some((p: { likedByFollowing: string[] }) => p.likedByFollowing.length > 1), true);
  assert.equal(new Set(page.map((p: { commentCount: number }) => p.commentCount)).size > 1, true);

  const prepare = db.prepare.bind(db);
  let queries = 0;
  db.prepare = ((sql: string) => (queries++, prepare(sql))) as typeof db.prepare;
  await feed(a);
  db.prepare = prepare;
  assert.equal(queries <= 17, true, `${queries} queries`);
});

test('sessions end after 90 days without use, or after a year', async () => {
  const [a, b, c] = [await register('Asha'), await register('Bina'), await register('Chitra')];
  const set = (u: User, column: string, value: number | string) =>
    db.prepare(`UPDATE sessions SET ${column} = ? WHERE user_id = (SELECT id FROM users WHERE snapname = ?)`).run(value, u.snapname);
  const status = async (u: User) => (await call('GET', '/users/me', undefined, u.token)).status;
  set(a, 'last_used_at', Date.now() - 91 * DAY);
  set(b, 'last_used_at', Date.now() - 80 * DAY);
  set(c, 'created_at', new Date(Date.now() - 366 * DAY).toISOString().slice(0, 19).replace('T', ' '));
  assert.deepEqual([await status(a), await status(b), await status(c)], [401, 200, 401]);
  const { last } = db.prepare('SELECT last_used_at last FROM sessions WHERE user_id = (SELECT id FROM users WHERE snapname = ?)').get(b.snapname) as { last: number };
  assert.equal(Date.now() - last < DAY, true); // using it keeps it going
});

test('a login elsewhere is reported, and only the latest one', async () => {
  const a = await register('Asha');
  const login = () => call('POST', '/auth/login', { identifier: a.snapname, password: 'secret123' });
  await login();
  await login();
  const { notifications } = (await call('GET', '/notifications', undefined, a.token)).body;
  assert.deepEqual(notifications.map((n: { type: string }) => n.type), ['login']);
});

test('one account cannot flood the app, and others are not affected', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const report = (u: User, path = '/reports') => call('POST', path, { targetType: 'user', targetId: 1, reason: 'test' }, u.token);
  const statuses = new Set<number>();
  for (let i = 0; i < 60; i++) statuses.add((await report(a)).status);
  assert.equal(statuses.has(429), false);
  assert.deepEqual([(await report(a)).status, (await report(a, '/Reports/')).status], [429, 429]);
  assert.notEqual((await report(b)).status, 429);
});

test('answers carry the security headers', async () => {
  const { headers } = await fetch(`${base}/health`);
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.match(headers.get('content-security-policy') ?? '', /default-src 'none'/);
  assert.equal(headers.get('x-powered-by'), null);
});
