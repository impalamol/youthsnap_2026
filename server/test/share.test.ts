import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const chat = async (a: User, b: User) => (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id as number;
const send = (id: number, u: User, body: object) => call('POST', `/messages/${id}`, body, u.token);
const last = async (id: number, u: User) => (await call('GET', `/messages/${id}`, undefined, u.token)).body.messages.at(-1);
const makePost = async (u: User, extra: object = {}) =>
  (await call('POST', '/posts', { kind: 'photo', title: 'Trek', photos: [{ url: '/uploads/a.jpg', aspect: 1 }], ...extra }, u.token)).body.post.id as number;

test('photos in chat, with an inbox preview', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const id = await chat(a, b);
  assert.equal((await send(id, a, { mediaUrl: '/uploads/p.jpg' })).status, 201);
  const m = await last(id, b);
  assert.deepEqual([m.kind, m.mediaUrl, m.body], ['photo', '/uploads/p.jpg', '']);
  assert.equal((await call('GET', '/messages', undefined, b.token)).body.conversations[0].lastMessage.body, '📷 Photo');
  assert.equal((await send(id, a, {})).status, 400);
  assert.equal((await send(id, a, { mediaUrl: 'https://evil.example/x.jpg' })).status, 400);
});

test('photos never pass between a teen and an adult', async () => {
  const [adult, teen, friend] = [await register('Adult', yearsAgo(25)), await register('Teen', yearsAgo(15)), await register('Friend', yearsAgo(16))];
  await call('POST', `/users/${adult.snapname}/follow`, {}, teen.token);
  const id = await chat(teen, adult);
  assert.equal((await send(id, adult, { body: 'hello' })).status, 201);
  assert.equal((await send(id, adult, { mediaUrl: '/uploads/p.jpg' })).status, 403);
  assert.equal((await send(id, teen, { mediaUrl: '/uploads/p.jpg' })).status, 403);
  assert.equal((await call('GET', `/messages/${id}`, undefined, teen.token)).body.conversation.canSendPhotos, false);
  // Two teens (both private, following each other) can.
  for (const [x, y] of [[teen, friend], [friend, teen]] as const) {
    await call('POST', `/users/${y.snapname}/follow`, {}, x.token);
    await call('POST', `/users/${x.snapname}/follow-request`, {}, y.token);
  }
  assert.equal((await send(await chat(teen, friend), teen, { mediaUrl: '/uploads/p.jpg' })).status, 201);
});

test('sharing a post respects privacy, share control and deletion', async () => {
  const [author, a, b] = [await register('Author'), await register('Asha'), await register('Bina')];
  const id = await chat(a, b);
  const post = await makePost(author);
  assert.equal((await send(id, a, { postId: post, body: 'look' })).status, 201);
  assert.deepEqual([(await last(id, b)).post.id, (await last(id, b)).post.title], [post, 'Trek']);

  assert.equal((await send(id, a, { postId: await makePost(author, { controls: { share: false } }) })).status, 400);

  // a follows the now-private author and b doesn't: only a sees the preview.
  await call('POST', `/users/${author.snapname}/follow`, {}, a.token);
  await call('PATCH', '/users/me', { isPrivate: true }, author.token);
  assert.equal((await last(id, a)).post.id, post);
  assert.equal((await last(id, b)).post, null);
  assert.equal((await send(id, b, { postId: post })).status, 404);

  await call('DELETE', `/posts/${post}`, undefined, author.token);
  const gone = await last(id, a);
  assert.deepEqual([gone.kind, gone.post, gone.body], ['post', null, 'look']);
});

test('contacts lists recent chats and follows, never blocked people or teens who did not follow back', async () => {
  const [me, chatted, followed, blocked, teen] = [
    await register('Me'),
    await register('Chatted'),
    await register('Followed'),
    await register('Blocked'),
    await register('Teen', yearsAgo(15)),
  ];
  await send(await chat(me, chatted), me, { body: 'hi' });
  for (const u of [followed, blocked]) await call('POST', `/users/${u.snapname}/follow`, {}, me.token);
  await call('POST', `/users/${me.snapname}/block`, {}, blocked.token);
  await call('POST', `/users/${teen.snapname}/follow`, {}, me.token);
  await call('POST', `/users/${me.snapname}/follow-request`, {}, teen.token);
  const { users } = (await call('GET', '/messages/contacts', undefined, me.token)).body;
  assert.deepEqual(users.map((u: { snapname: string }) => u.snapname), [chatted.snapname, followed.snapname]);
});
