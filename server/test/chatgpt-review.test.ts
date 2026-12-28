import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adultBornBy, ageOn, consoleOtpSender, otpSender } from '../src/lib.ts';
import { pickFrame } from '../src/routes/famebox.ts';
import { call, db, register } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const block = (by: User, whom: User) => call('POST', `/users/${whom.snapname}/block`, {}, by.token);

test('a server for real people does not start without a way to send codes', () => {
  assert.equal(otpSender(true), consoleOtpSender);
  assert.throws(() => otpSender(false), /provider/);
});

test('the number of comments is the number you can read, whoever blocked whom', async () => {
  const [author, a, b, c] = [await register('Asha'), await register('Bina'), await register('Chitra'), await register('Dev')];
  const id = (await call('POST', '/posts', { kind: 'text', body: 'Hello' }, author.token)).body.post.id;
  const say = (u: User, body: string, more = {}) => call('POST', `/posts/${id}/comments`, { body, ...more }, u.token);
  const first = (await say(a, 'one')).body.id;
  await say(c, 'answer', { parentId: first });
  const secret = (await say(c, 'only for you', { isPrivate: true })).body.id;
  const seen = async (u: User) => {
    const list = (await call('GET', `/posts/${id}/comments`, undefined, u.token)).body.comments.length;
    assert.equal((await call('GET', `/posts/${id}`, undefined, u.token)).body.post.commentCount, list);
    return list;
  };
  assert.deepEqual([await seen(author), await seen(b), await seen(a)], [3, 2, 2]);
  // Nobody can answer a comment they can't read.
  assert.equal((await say(b, 'hm', { parentId: secret })).status, 400);
  await block(b, a);
  assert.deepEqual([await seen(b), await seen(a), await seen(author)], [0, 2, 3]);
  assert.equal((await say(b, 'hm', { parentId: first })).status, 400);
  await say(b, 'two');
  assert.deepEqual([await seen(a), await seen(c)], [2, 4]);
});

test('no unread badge for a chat that a block has hidden, in both directions', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id;
  await call('POST', `/messages/${chat}`, { body: 'hi' }, a.token);
  await call('POST', `/messages/${chat}`, { body: 'hello' }, b.token);
  const unread = async (u: User) => (await call('GET', '/messages/unread', undefined, u.token)).body.unread;
  assert.deepEqual([await unread(a), await unread(b)], [1, 1]);
  await block(a, b);
  assert.deepEqual([await unread(a), await unread(b)], [0, 0]);
});

test('people turn 18 at midnight in India, also for contests and SnapStars', () => {
  const adult = (dob: string, now: string) => !!(db.prepare(`SELECT ? <= ${adultBornBy('?')} ok`).get(dob, now) as { ok: number }).ok;
  for (const now of ['2026-05-09 18:29:59', '2026-05-09 18:30:00', '2026-05-10 03:00:00', '2026-02-28 12:00:00', '2026-02-28 19:00:00']) {
    for (const dob of ['2008-05-09', '2008-05-10', '2008-05-11', '2008-02-28', '2008-02-29', '2008-03-01']) {
      assert.equal(adult(dob, now), ageOn(dob, new Date(`${now.replace(' ', 'T')}Z`)) >= 18, `${dob} at ${now}`);
    }
  }
});

test('FameBox takes somebody else when the person of today is suspended or goes private', async () => {
  const people = [await register('Asha'), await register('Bina'), await register('Chitra')];
  const viewer = await register('Dev');
  const find = (u: User) => db.prepare('SELECT id FROM users WHERE snapname = ?').get(u.snapname) as { id: number };
  for (const u of people) for (let i = 0; i < 2; i++) await call('POST', '/posts', { kind: 'video', mediaUrl: '/uploads/v.mp4', durationMs: 5000 }, u.token);
  db.prepare("UPDATE users SET suspended_until = '9999-12-31 00:00:00' WHERE id = ?").run(find(people[0]).id);
  const frame = async () => (await call('GET', '/famebox', undefined, viewer.token)).body.frame?.user.snapname;
  const first = await frame();
  assert.ok(first === people[1].snapname || first === people[2].snapname); // never the suspended one
  await call('PATCH', '/users/me', { isPrivate: true }, people.find((u) => u.snapname === first)!.token);
  const second = await frame();
  assert.ok(second && second !== first && second !== people[0].snapname);
  pickFrame(db);
  assert.equal(await frame(), second); // and then stays
});
