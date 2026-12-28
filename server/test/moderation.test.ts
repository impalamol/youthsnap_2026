import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register } from './helpers.ts';

const admin = async () => {
  const u = await register('Admin');
  db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(u.snapname);
  return u;
};
const post = async (token: string, body: string) => (await call('POST', '/posts', { kind: 'text', body }, token)).body.post.id as number;
const report = (token: string, targetType: string, targetId: number, reason = 'This is spam') => call('POST', '/reports', { targetType, targetId, reason }, token);

test('only admins get in', async () => {
  const user = await register('Asha');
  for (const path of ['/admin/reports', '/admin/feedback', '/admin/suspended']) {
    assert.equal((await call('GET', path)).status, 401);
    assert.equal((await call('GET', path, undefined, user.token)).status, 404);
  }
  assert.equal((await call('POST', '/admin/reports/resolve', { type: 'post', id: 1, action: 'remove' }, user.token)).status, 404);
});

test('reports are grouped; dismiss keeps the post, remove deletes it and keeps a copy', async () => {
  const [a, b, c, boss] = [await register('Asha'), await register('Bina'), await register('Chetan'), await admin()];
  const [good, bad] = [await post(a.token, 'Fine'), await post(a.token, 'Buy followers')];
  await report(b.token, 'post', bad);
  await report(b.token, 'post', bad, 'Scam');
  await report(c.token, 'post', bad);
  await report(b.token, 'post', good);
  const list = async () => (await call('GET', '/admin/reports', undefined, boss.token)).body.reports;
  const [first, second] = await list();
  assert.deepEqual([first.id, first.people, first.reasons.sort(), first.evidence[0].text, first.author.snapname], [bad, 2, ['Scam', 'This is spam'], 'Buy followers', a.snapname]);
  assert.equal(second.id, good);

  const resolve = (id: number, action: string) => call('POST', '/admin/reports/resolve', { type: 'post', id, action }, boss.token);
  assert.equal((await resolve(good, 'dismiss')).status, 200);
  assert.equal((await resolve(bad, 'remove')).status, 200);
  assert.deepEqual(await list(), []);
  assert.equal((await call('GET', `/posts/${good}`, undefined, b.token)).status, 200);
  assert.equal((await call('GET', `/posts/${bad}`, undefined, a.token)).status, 404);
  const log = db.prepare("SELECT snapshot FROM moderation_log WHERE action = 'remove' AND target_id = ?").get(bad) as { snapshot: string };
  assert.equal(JSON.parse(log.snapshot).body, 'Buy followers');
  const told = (await call('GET', '/notifications', undefined, a.token)).body.notifications.map((n: { type: string }) => n.type);
  assert.ok(told.includes('content_removed'));
});

test('a suspended person is logged out and can’t log in until it is lifted', async () => {
  const [a, b, boss, other] = [await register('Asha'), await register('Bina'), await admin(), await admin()];
  const id = (db.prepare('SELECT id FROM users WHERE snapname = ?').get(a.snapname) as { id: number }).id;
  const bossId = (db.prepare('SELECT id FROM users WHERE snapname = ?').get(other.snapname) as { id: number }).id;
  await report(b.token, 'user', id, 'Bullying');
  const resolve = (body: object) => call('POST', '/admin/reports/resolve', { type: 'user', ...body }, boss.token);
  assert.equal((await resolve({ id, action: 'remove' })).status, 400);
  await report(b.token, 'user', bossId, 'Rude');
  assert.equal((await resolve({ id: bossId, action: 'suspend' })).status, 400);
  assert.equal((await resolve({ id, action: 'suspend', days: 7 })).status, 200);
  assert.equal((await call('GET', '/users/me', undefined, a.token)).status, 401);
  const login = () => call('POST', '/auth/login', { identifier: a.snapname, password: 'secret123' });
  const refused = await login();
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /suspended until \d\d-\d\d-\d{4}/);
  assert.deepEqual((await call('GET', '/admin/suspended', undefined, boss.token)).body.users.map((x: { user: { snapname: string } }) => x.user.snapname), [a.snapname]);
  assert.equal((await call('DELETE', `/admin/suspended/${a.snapname}`, undefined, boss.token)).status, 204);
  assert.equal((await login()).status, 200);
});

test('every kind of thing that can be reported can be opened', async () => {
  const [a, b, boss] = [await register('Asha'), await register('Bina'), await admin()];
  const p = await post(a.token, 'Hi');
  const comment = (await call('POST', `/posts/${p}/comments`, { body: 'Rude' }, a.token)).body.id;
  const story = (await call('POST', '/stories', { mediaUrl: '/uploads/a.jpg', mediaType: 'image' }, a.token)).body.story.id;
  const challenge = (await call('POST', '/challenges', { title: 'Rain', hashtags: '#rain', type: 'photo', days: 3 }, a.token)).body.challenge.id;
  const things: [string, number][] = [['comment', comment], ['story', story], ['challenge', challenge]];
  for (const [type, id] of things) assert.equal((await report(b.token, type, id)).status, 201);
  const { reports } = (await call('GET', '/admin/reports', undefined, boss.token)).body;
  for (const [type, id] of things) {
    assert.equal(reports.find((x: { type: string; id: number }) => x.type === type && x.id === id)?.author.snapname, a.snapname, type);
    assert.equal((await call('POST', '/admin/reports/resolve', { type, id, action: 'remove' }, boss.token)).status, 200, type);
  }
});

test('feedback is read and ticked off', async () => {
  const [a, boss] = [await register('Asha'), await admin()];
  await call('POST', '/feedback', { message: 'The camera does not open', device: 'Android 15' }, a.token);
  const [item] = (await call('GET', '/admin/feedback', undefined, boss.token)).body.feedback;
  assert.deepEqual([item.message, item.device, item.author.snapname], ['The camera does not open', 'Android 15', a.snapname]);
  await call('POST', `/admin/feedback/${item.id}/done`, {}, boss.token);
  assert.deepEqual((await call('GET', '/admin/feedback', undefined, boss.token)).body.feedback, []);
});
