import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ageOn, containsWord } from '../src/lib.ts';
import { base, call, db, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const addPost = async (u: User) => (await call('POST', '/posts', { kind: 'text', body: 'hello' }, u.token)).body.post.id as number;
const comments = async (id: number, u: User) =>
  (await call('GET', `/posts/${id}/comments`, undefined, u.token)).body.comments.map((c: { body: string; hidden: boolean }) => [c.body, c.hidden]);

test('a birthday starts at midnight in India', () => {
  assert.equal(ageOn('2013-12-28', new Date('2026-12-27T18:29:00Z')), 12); // 11:59 PM on the 27th
  assert.equal(ageOn('2013-12-28', new Date('2026-12-27T18:31:00Z')), 13); // 12:01 AM on the 28th
});

test('hidden words match whole words in any script', () => {
  assert.ok(containsWord('You are STUPID!', ['stupid']));
  assert.ok(containsWord('तू मूर्ख आहेस', ['मूर्ख']));
  assert.ok(!containsWord('a class act', ['ass']));
  assert.ok(!containsWord('मूर्खपणा', ['मूर्ख']));
  assert.ok(containsWord('that is a+b (ok)', ['a+b (ok)']));
  assert.ok(!containsWord('anything', []));
});

test('comments with hidden words are seen only by their writer and the post’s author', async () => {
  const [a, rude, other] = [await register('Asha'), await register('Rude'), await register('Other')];
  const id = await addPost(a);
  const say = (body: string) => call('POST', `/posts/${id}/comments`, { body }, rude.token);
  await say('so ugly');
  await call('PATCH', '/users/me', { hiddenWords: ['Ugly', 'ugly', 'loser'] }, a.token);
  assert.deepEqual((await call('GET', '/users/me', undefined, a.token)).body.user.hiddenWords, ['ugly', 'loser']);
  const notified = async () => (await call('GET', '/notifications', undefined, a.token)).body.notifications.length;
  const before = await notified();
  await say('what a loser');
  assert.equal(await notified(), before);
  await say('nice');

  assert.deepEqual(await comments(id, other), [['nice', false]]);
  assert.deepEqual(await comments(id, rude), [['so ugly', false], ['what a loser', false], ['nice', false]]);
  assert.deepEqual(await comments(id, a), [['so ugly', true], ['what a loser', true], ['nice', false]]);
  assert.equal((await call('GET', `/posts/${id}`, undefined, other.token)).body.post.commentCount, 1);
  await call('PATCH', '/users/me', { hiddenWords: [] }, a.token);
  assert.equal((await comments(id, other)).length, 3);
});

test('blocked list, and logging out other devices', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const blocked = async () => (await call('GET', '/users/me/blocked', undefined, a.token)).body.users.map((u: { snapname: string }) => u.snapname);
  await call('POST', `/users/${b.snapname}/block`, {}, a.token);
  assert.deepEqual(await blocked(), [b.snapname]);
  await call('DELETE', `/users/${b.snapname}/block`, undefined, a.token);
  assert.deepEqual(await blocked(), []);

  const second = (await call('POST', '/auth/login', { identifier: a.snapname, password: 'secret123' })).body.token;
  assert.equal((await call('POST', '/auth/logout-others', {}, second)).body.signedOut, 1);
  assert.equal((await call('GET', '/users/me', undefined, a.token)).status, 401);
  assert.equal((await call('GET', '/users/me', undefined, second)).status, 200);
  assert.equal((await call('GET', '/users/me', undefined, b.token)).status, 200);
  assert.equal((await call('POST', '/auth/logout-others')).status, 401);
});

test('deleting an account needs the password and removes its content and files, but not files others use', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const upload = async () => {
    const form = new FormData();
    form.append('file', new Blob(['x'], { type: 'image/jpeg' }), 'a.jpg');
    const res = await fetch(`${base}/uploads`, { method: 'POST', headers: { authorization: `Bearer ${a.token}` }, body: form });
    return ((await res.json()) as { url: string }).url;
  };
  const [own, shared] = [await upload(), await upload()];
  const photo = (u: User, url: string) => call('POST', '/posts', { kind: 'photo', photos: [{ url, aspect: 1 }] }, u.token);
  const postId = (await photo(a, own)).body.post.id;
  await photo(a, shared);
  assert.equal((await photo(b, shared)).status, 403);
  // Before uploads had an owner, two people could use one file.
  db.prepare('DELETE FROM upload_owners WHERE url = ?').run(shared);
  const theirs = (await photo(b, shared)).body.post.id;
  await call('POST', `/posts/${theirs}/comments`, { body: 'hi' }, a.token);
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id;
  await call('POST', `/messages/${chat}`, { body: 'hello' }, b.token);

  assert.equal((await call('POST', '/users/me/delete', { password: 'wrong' }, a.token)).status, 400);
  assert.equal((await call('GET', `/posts/${postId}`, undefined, b.token)).status, 200);
  assert.equal((await call('POST', '/users/me/delete', { password: 'secret123' }, a.token)).status, 204);

  assert.equal((await call('GET', '/users/me', undefined, a.token)).status, 401);
  assert.equal((await call('POST', '/auth/login', { identifier: a.snapname, password: 'secret123' })).status, 401);
  assert.equal((await call('GET', `/posts/${postId}`, undefined, b.token)).status, 404);
  assert.deepEqual(await comments(theirs, b), []);
  assert.deepEqual((await call('GET', '/messages', undefined, b.token)).body.conversations, []);
  assert.equal((db.prepare('SELECT COUNT(*) n FROM messages WHERE conversation_id = ?').get(chat) as { n: number }).n, 0);
  assert.notEqual((await fetch(base + own)).status, 200);
  assert.equal((await fetch(base + shared)).status, 200);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('adults can’t gather, find or recognise teens they have nothing to do with', async () => {
  const [teen, friend, adult] = [await register('Zoya', yearsAgo(15)), await register('Zubin', yearsAgo(16)), await register('Zorawar')];
  await call('PATCH', '/users/me', { isPrivate: false }, teen.token);
  const topic = { kind: 'general', topic: 'Life at school', ageGroup: '13-17' };
  const challenge = { title: 'Dance', description: 'Show it', hashtags: 'dance', type: 'any', days: 3, ageGroup: '13-17' };
  assert.deepEqual([(await call('POST', '/discussions', topic, adult.token)).status, (await call('POST', '/discussions', topic, teen.token)).status], [403, 201]);
  assert.deepEqual([(await call('POST', '/challenges', challenge, adult.token)).status, (await call('POST', '/challenges', challenge, teen.token)).status], [403, 201]);

  const names = (body: { users: { snapname: string }[] }) => body.users.map((u) => u.snapname);
  const search = async (u: { token: string }, q: string) => names((await call('GET', `/search?q=${q}`, undefined, u.token)).body);
  const suggested = async (u: { token: string }) => names((await call('GET', '/users/suggestions', undefined, u.token)).body);
  assert.ok(!(await search(adult, 'Zo')).includes(teen.snapname));
  assert.ok((await search(adult, teen.snapname)).includes(teen.snapname)); // knows the exact name
  assert.ok((await search(friend, 'Zo')).includes(teen.snapname));
  assert.ok((await search(friend, 'Zo')).includes(adult.snapname));
  assert.ok(!(await suggested(adult)).some((s) => s === teen.snapname || s === friend.snapname));
  assert.ok((await suggested(friend)).includes(teen.snapname));

  // The refusal is the same as after a block, so it says nothing about their age.
  const other = await register('Zara');
  await call('POST', `/users/${adult.snapname}/block`, {}, other.token);
  const refusal = async (u: { snapname: string }) => (await call('POST', `/messages/with/${u.snapname}`, {}, adult.token)).body.error;
  assert.equal(await refusal(teen), await refusal(other));

  await call('POST', `/users/${adult.snapname}/follow`, {}, teen.token);
  assert.ok((await search(adult, 'Zo')).includes(teen.snapname));
});
