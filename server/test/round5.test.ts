import assert from 'node:assert/strict';
import { test } from 'node:test';
import { watchReported } from '../src/evidence.ts';
import { call, db, register, settle } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const makeAdmin = async () => {
  const u = await register('Boss');
  db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(u.snapname);
  return u;
};
const write = async (u: User, body: string) => (await call('POST', '/posts', { kind: 'text', body }, u.token)).body.post.id as number;
const report = (u: User, targetType: string, targetId: number, reason = 'Rude') => call('POST', '/reports', { targetType, targetId, reason }, u.token);

test('sending a story or a message again after a lost answer doesn’t double it', async () => {
  const [a, b] = [await register('Anu'), await register('Bela')];
  const story = (clientKey: string) => call('POST', '/stories', { mediaUrl: '/uploads/s.jpg', mediaType: 'image', clientKey }, a.token);
  const [one, again, other] = [await story('story-key-1'), await story('story-key-1'), await story('story-key-2')];
  assert.equal(one.body.story.id, again.body.story.id);
  assert.notEqual(one.body.story.id, other.body.story.id);
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id as number;
  const say = (u: User, clientKey?: string) => call('POST', `/messages/${chat}`, { body: 'hi', clientKey }, u.token);
  const sent = [await say(a, 'chat-key-1'), await say(a, 'chat-key-1'), await say(b, 'chat-key-1'), await say(a), await say(a)];
  assert.deepEqual(sent.map((x) => x.status), [201, 201, 201, 201, 201]);
  assert.equal(new Set(sent.map((x) => x.body.message.id)).size, 4);
  assert.match((await call('POST', '/stories', { mediaUrl: '/uploads/s.mp4', mediaType: 'video' }, a.token)).body.error, /could not be read/);
});

test('signing up again after a lost answer goes on with the code', async () => {
  const form = { firstName: 'Lata', lastName: 'Rao', email: 'lata@example.com', mobile: '9811122233', snapname: 'lata.r', password: 'secret123', dob: '2000-01-01', acceptTerms: true };
  const first = await call('POST', '/auth/signup', form);
  const again = await call('POST', '/auth/signup', { ...form, firstName: 'Lataa' });
  assert.deepEqual([first.status, again.status, again.body.userId], [201, 201, first.body.userId]);
  assert.equal((await call('POST', '/auth/signup', { ...form, password: 'other1234' })).status, 409); // somebody else
  const verify = () => call('POST', '/auth/verify', { userId: again.body.userId, code: again.body.devCode });
  const done = await verify();
  assert.deepEqual([done.status, done.body.user.name], [200, 'Lataa Rao']);
  const twice = await verify();
  assert.deepEqual([twice.status, twice.body.error], [409, 'Your account is ready. Log in to continue.']);
  assert.equal((await call('POST', '/auth/resend', { userId: again.body.userId })).status, 409);
  assert.equal((await call('POST', '/auth/signup', form)).status, 409);
});

test('a decision only counts for what the admin has seen', async () => {
  const [a, b, boss] = [await register('Asa'), await register('Boa'), await makeAdmin()];
  const id = await write(a, 'First words');
  await report(b, 'post', id);
  const [seen] = (await call('GET', '/admin/reports', undefined, boss.token)).body.reports;
  await call('DELETE', `/posts/${id}`, undefined, a.token);
  assert.equal(await write(a, 'Something nice'), id);
  await report(b, 'post', id);
  const old = await call('POST', '/admin/reports/resolve', { type: 'post', id, gone: 0, upTo: seen.upTo, action: 'dismiss' }, boss.token);
  assert.equal(old.status, 409);
  assert.equal((await settle(boss.token, { type: 'post', id, action: 'dismiss' })).status, 200);
});

test('each version of a changed post is kept, the latest first', async () => {
  const [a, b, boss] = [await register('Edi'), await register('Fay'), await makeAdmin()];
  const id = await write(a, 'Version 1');
  await report(b, 'post', id);
  await report(b, 'post', id);
  for (let i = 2; i <= 7; i++) {
    assert.equal((await call('PATCH', `/posts/${id}`, { body: `Version ${i}` }, a.token)).status, 200);
    await report(b, 'post', id);
  }
  const found = (await call('GET', '/admin/reports', undefined, boss.token)).body.reports.find((x: { type: string; id: number }) => x.type === 'post' && x.id === id);
  assert.deepEqual(found.evidence.map((e: { text: string }) => e.text), [7, 6, 5, 4, 3, 2, 1].map((i) => `Version ${i}`));
});

test('reports from before evidence was kept find their author, or are marked as gone', async () => {
  const [a, b, boss] = [await register('Old'), await register('New'), await makeAdmin()];
  const [id, late] = [await write(a, 'Old post'), await write(a, 'Written after the report')];
  const { id: reporter } = db.prepare('SELECT id FROM users WHERE snapname = ?').get(b.snapname) as { id: number };
  const add = db.prepare("INSERT INTO reports (reporter_id, target_type, target_id, reason, created_at) VALUES (?, 'post', ?, 'spam', ?)");
  add.run(reporter, id, '2099-01-01 00:00:00');
  add.run(reporter, late, '2020-01-01 00:00:00');
  watchReported(db);
  const reports = (await call('GET', '/admin/reports', undefined, boss.token)).body.reports.filter((x: { id: number }) => x.id === id || x.id === late);
  assert.deepEqual(reports.map((x: { id: number; gone: number; author: { snapname: string } | null }) => [x.id, !!x.gone, x.author?.snapname ?? null]), [[id, false, a.snapname], [late, true, null]]);
  assert.equal((await settle(boss.token, { type: 'post', id, action: 'remove' })).status, 200);
});
