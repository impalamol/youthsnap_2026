import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runContests, startContest } from '../src/contests.ts';
import { noteUpload } from '../src/old-files.ts';
import { call, db, register } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const idOf = (u: User) => (db.prepare('SELECT id FROM users WHERE snapname = ?').get(u.snapname) as { id: number }).id;
const form = (snapname: string, mobile: string) => ({ firstName: 'Num', lastName: 'Ber', email: `${snapname}@example.com`, mobile, snapname, password: 'secret123', dob: '2000-01-01', acceptTerms: true });

test('a SnapName can’t be somebody’s mobile number', async () => {
  assert.equal((await call('POST', '/auth/signup', form('9876501234', '9876505678'))).status, 400);
  assert.deepEqual((await call('GET', '/auth/snapname-available?name=9876501234')).body, { available: false, valid: false });
  // One from before the rule doesn't get in the way of the owner of the number.
  const [old, owner] = [await register('Old'), await register('Owner')];
  db.prepare("UPDATE users SET snapname = '9876501234' WHERE id = ?").run(idOf(old));
  db.prepare("UPDATE users SET mobile = '+919876501234' WHERE id = ?").run(idOf(owner));
  const login = await call('POST', '/auth/login', { identifier: '9876501234', password: 'secret123' });
  assert.equal(login.body.user?.snapname, owner.snapname);
});

test('nobody can use a file that somebody else uploaded', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  noteUpload(db, '/uploads/asha.jpg', idOf(a));
  const story = (u: User) => call('POST', '/stories', { mediaUrl: '/uploads/asha.jpg', mediaType: 'image' }, u.token);
  const post = (u: User) => call('POST', '/posts', { kind: 'photo', photos: [{ url: '/uploads/asha.jpg', aspect: 1 }] }, u.token);
  assert.deepEqual([(await story(b)).status, (await post(b)).status, (await story(a)).status, (await post(a)).status], [403, 403, 201, 201]);
  assert.equal((await call('PATCH', '/users/me', { coverUrls: ['/uploads/asha.jpg'] }, b.token)).status, 403);
});

test('votes of suspended accounts don’t count', async () => {
  const [one, two, fair, bad1, bad2] = [await register('One'), await register('Two'), await register('Fair'), await register('Bada'), await register('Badb')];
  for (const u of [one, two]) db.prepare("UPDATE users SET gender = 'female', is_private = 0, dob = '2000-01-01' WHERE id = ?").run(idOf(u));
  for (const u of [one, two]) assert.ok((await call('POST', `/users/${u.snapname}/follow`, undefined, fair.token)).status < 300);
  const contest = startContest(db, 'nation', Date.now() - 1000, Date.now() + 60_000);
  const entry = (u: User) => (db.prepare('SELECT id FROM contest_entries WHERE contest_id = ? AND author_id = ?').get(contest, idOf(u)) as { id: number }).id;
  const vote = async (u: User, entryId: number) => assert.equal((await call('POST', `/contests/${contest}/vote`, { entryId }, u.token)).status, 200);
  await vote(bad1, entry(one));
  await vote(bad2, entry(one));
  await vote(fair, entry(two));
  for (const u of [bad1, bad2]) db.prepare("UPDATE users SET suspended_until = '9999-12-31 00:00:00' WHERE id = ?").run(idOf(u));
  runContests(db, Date.now() + 120_000);
  const won = db.prepare('SELECT author_id FROM contest_entries WHERE contest_id = ? AND won = 1').all(contest) as { author_id: number }[];
  assert.deepEqual(won.map((w) => w.author_id), [idOf(two)]);
});

test('a new password lets the owner in after strangers used up the tries', async () => {
  const u = await register('Lock');
  const login = (password: string) => call('POST', '/auth/login', { identifier: u.snapname, password });
  for (let i = 0; i < 10; i++) await login('wrong12345');
  assert.equal((await login('secret123')).status, 429);
  const { devCode } = (await call('POST', '/auth/forgot', { identifier: u.snapname })).body;
  assert.equal((await call('POST', '/auth/reset', { identifier: u.snapname, code: devCode, newPassword: 'brandnew77' })).status, 200);
  assert.equal((await login('brandnew77')).status, 200);
});
