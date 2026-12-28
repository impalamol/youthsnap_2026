import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';
import { adultBornBy, ageOn, consoleOtpSender, otpSender } from '../src/lib.ts';
import { mediaLinks } from '../src/media-links.ts';
import { pickFrame } from '../src/routes/famebox.ts';
import { call, db, register } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const block = (by: User, whom: User) => call('POST', `/users/${whom.snapname}/block`, {}, by.token);

test('a server for real people does not start without a way to send codes', () => {
  assert.equal(otpSender(true, null), consoleOtpSender);
  assert.throws(() => otpSender(false, null), /Email is not set up/);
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

test('an answer to a private or hidden comment is not shown or counted without it', async () => {
  const [author, a, b] = [await register('Asha'), await register('Bina'), await register('Chitra')];
  const id = (await call('POST', '/posts', { kind: 'text', body: 'Hello' }, author.token)).body.post.id;
  const say = async (u: User, body: string, more = {}) => (await call('POST', `/posts/${id}/comments`, { body, ...more }, u.token)).body.id;
  const seen = async (u: User) => {
    const { comments } = (await call('GET', `/posts/${id}/comments`, undefined, u.token)).body;
    assert.equal((await call('GET', `/posts/${id}`, undefined, u.token)).body.post.commentCount, comments.length);
    return comments.length;
  };
  const secret = await say(a, 'only for you', { isPrivate: true });
  await say(author, 'thanks', { parentId: secret });
  assert.deepEqual([await seen(author), await seen(a), await seen(b)], [2, 2, 0]);
  await call('PATCH', '/users/me', { hiddenWords: ['rude'] }, author.token);
  const hidden = await say(a, 'rude word');
  await say(author, 'please don’t', { parentId: hidden });
  assert.deepEqual([await seen(author), await seen(a), await seen(b)], [4, 4, 0]);
});

test('saved posts and hashtags go on after the first page', async () => {
  const a = await register('Asha');
  for (let i = 0; i < 55; i++) {
    const { id } = (await call('POST', '/posts', { kind: 'text', body: `post ${i} #longlist` }, a.token)).body.post;
    await call('PUT', `/posts/${id}/save`, {}, a.token);
  }
  for (const path of ['/posts/saved', '/posts/hashtag/longlist']) {
    const all: number[] = [];
    for (;;) {
      const page = (await call('GET', `${path}?before=${all.at(-1) ?? ''}`, undefined, a.token)).body.posts as { id: number }[];
      if (!page.length) break;
      all.push(...page.map((p) => p.id));
    }
    assert.deepEqual([all.length, new Set(all).size], [55, 55], path);
  }
});

test('a post that is sent twice is there once', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const send = (u: User, body = 'Hello') => call('POST', '/posts', { kind: 'text', body, clientKey: 'phone-key-1' }, u.token);
  const [one, two] = [await send(a), await send(a)];
  assert.deepEqual([one.status, two.status, one.body.post.id], [201, 201, two.body.post.id]);
  assert.equal((await send(a, 'Other words')).status, 409);
  const photo = (url: string) => call('POST', '/posts', { kind: 'photo', photos: [{ url: '/uploads/1.jpg', aspect: 1 }, { url, aspect: 1 }], clientKey: 'phone-key-2' }, a.token);
  assert.deepEqual([(await photo('/uploads/2.jpg')).status, (await photo('/uploads/2.jpg')).status, (await photo('/uploads/3.jpg')).status], [201, 201, 409]);
  assert.notEqual((await send(b)).body.post.id, one.body.post.id);
});

test('files open only with a signed link, for a day or two', async (t) => {
  const uploadDir = mkdtempSync(join(tmpdir(), 'ys-'));
  writeFileSync(join(uploadDir, 'secret.jpg'), 'picture');
  const server = createApp(db, { uploadDir, signMedia: true, sendOtp: () => {} }).listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const a = await register('Asha');
  const ask = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${a.token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  const open = async (path: string) => (await fetch(base + path)).status;
  const link = mediaLinks(db).sign('/uploads/secret.jpg');
  assert.deepEqual([await open(link), await open('/uploads/secret.jpg'), await open(link.slice(0, -1) + (link.endsWith('A') ? 'B' : 'A'))], [200, 403, 403]);
  assert.equal(await open(link.replace(/d=\d+/, (d) => `d=${Number(d.slice(2)) + 1}`)), 403);
  for (const [hours, status] of [[23, 200], [49, 403]]) {
    const old = mediaLinks(db, () => Date.now() - hours * 60 * 60_000).sign('/uploads/secret.jpg');
    assert.equal(await open(old), status, `${hours} hours`);
  }
  // Stored clean, given out signed; a bare file name or a text can't be turned into a link.
  assert.equal((await ask('POST', '/posts', { kind: 'photo', mediaUrl: '/uploads/secret.jpg' })).status, 400);
  const { post } = (await ask('POST', '/posts', { kind: 'photo', photos: [{ url: link, aspect: 1 }], body: '/uploads/secret.jpg' })).body;
  assert.equal(await open(post.photos[0].url), 200);
  assert.equal(post.body, '/uploads/secret.jpg');
  assert.equal((db.prepare('SELECT media_url u FROM posts WHERE id = ?').get(post.id) as { u: string }).u, '/uploads/secret.jpg');
  const covers = (await ask('PATCH', '/users/me', { coverUrls: [link], avatarUrl: link })).body.user;
  assert.deepEqual([await open(covers.coverUrls[0]), await open(covers.avatarUrl)], [200, 200]);
});
