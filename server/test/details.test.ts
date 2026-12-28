import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register } from './helpers.ts';

test('comments can be liked by those who can read them, and a post tells who liked it', async () => {
  const [author, reader, other] = [await register('Author'), await register('Reader'), await register('Other')];
  const { post } = (await call('POST', '/posts', { kind: 'text', body: 'Hello' }, author.token)).body;
  const comment = async (isPrivate: boolean) => (await call('POST', `/posts/${post.id}/comments`, { body: 'Nice', isPrivate }, reader.token)).body.id;
  const [open, secret] = [await comment(false), await comment(true)];
  const like = (id: number, token: string, method = 'PUT') => call(method, `/posts/${post.id}/comments/${id}/like`, undefined, token);
  assert.equal((await like(open, other.token)).status, 204);
  assert.equal((await like(open, other.token)).status, 204);
  assert.equal((await like(secret, other.token)).status, 404);
  assert.equal((await like(secret, author.token)).status, 204);

  const seen = async (token: string) =>
    (await call('GET', `/posts/${post.id}/comments`, undefined, token)).body.comments.map((c: { likes: number; liked: boolean }) => [c.likes, c.liked]);
  assert.deepEqual(await seen(reader.token), [[1, false], [1, false]]);
  assert.deepEqual(await seen(other.token), [[1, true]]);
  const types = (await call('GET', '/notifications', undefined, reader.token)).body.notifications.map((n: { type: string }) => n.type);
  assert.equal(types.filter((x: string) => x === 'comment_like').length, 2);
  await like(open, other.token, 'DELETE');
  assert.deepEqual(await seen(other.token), [[0, false]]);

  await call('POST', `/posts/${post.id}/react`, { value: 1 }, reader.token);
  await call('POST', `/posts/${post.id}/react`, { value: 1 }, other.token);
  const likers = async (token: string) => (await call('GET', `/posts/${post.id}/likes`, undefined, token)).body.users.length;
  assert.equal(await likers(author.token), 2);
  await call('POST', `/users/${other.snapname}/block`, undefined, author.token);
  assert.equal(await likers(author.token), 1);
});

test('a reshared post reaches followers, unless its author is private or turned sharing off', async () => {
  const [author, fan, friend] = [await register('Author'), await register('Fan'), await register('Friend')];
  await call('POST', `/users/${fan.snapname}/follow`, undefined, friend.token);
  const add = async (controls = {}) => (await call('POST', '/posts', { kind: 'text', body: 'Look', controls }, author.token)).body.post.id as number;
  const [id, closed] = [await add(), await add({ share: false })];
  const own = (await call('POST', '/posts', { kind: 'text', body: 'Mine' }, fan.token)).body.post.id;
  const reshare = (postId: number, method = 'PUT', token = fan.token) => call(method, `/posts/${postId}/reshare`, undefined, token);
  const feed = async () => (await call('GET', '/posts/feed', undefined, friend.token)).body.posts as { id: number; resharedBy: { snapname: string } | null }[];

  assert.equal((await reshare(own)).status, 400);
  assert.equal((await reshare(closed)).status, 400);
  assert.deepEqual((await feed()).map((p) => p.id), [own]);
  const { post } = (await reshare(id)).body;
  assert.deepEqual([post.reshared, post.reshareCount], [true, 1]);
  await reshare(id);
  const seen = (await feed()).find((p) => p.id === id);
  assert.equal(seen?.resharedBy?.snapname, fan.snapname);
  const told = (await call('GET', '/notifications', undefined, author.token)).body.notifications.filter((n: { type: string }) => n.type === 'reshare');
  assert.equal(told.length, 1);

  await call('PATCH', '/users/me', { isPrivate: true }, author.token);
  assert.deepEqual((await feed()).map((p) => p.id), [own]);
  await call('PATCH', '/users/me', { isPrivate: false }, author.token);
  assert.equal((await reshare(id, 'DELETE')).body.post.reshareCount, 0);
  assert.deepEqual((await feed()).map((p) => p.id), [own]);
});

test('posts are saved in collections with your own names', async () => {
  const a = await register('Asha');
  const { post } = (await call('POST', '/posts', { kind: 'text', body: 'Recipe' }, a.token)).body;
  const save = async (body: object) => (await call('PUT', `/posts/${post.id}/save`, body, a.token)).body.post.savedIn;
  assert.equal(await save({}), 'Save for later');
  assert.equal(await save({ category: 'Food' }), 'Food');
  assert.deepEqual((await call('GET', '/posts/save-categories', undefined, a.token)).body.categories, [{ category: 'Food', count: 1 }]);
});

test('chat: reply to a message, react to it and unsend it', async () => {
  const [a, b, c] = [await register('Asha'), await register('Bala'), await register('Chitra')];
  await call('POST', `/users/${b.snapname}/follow`, undefined, a.token);
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id;
  const send = async (body: object, token = a.token) => call('POST', `/messages/${chat}`, body, token);
  const first = (await send({ body: 'Trek on Sunday?' })).body.message.id;
  const answer = (await send({ body: 'Yes!', replyTo: first }, b.token)).body.message;
  assert.deepEqual(answer.replyTo, { id: first, body: 'Trek on Sunday?', isMine: false });
  assert.equal((await send({ body: 'x', replyTo: 9999 })).status, 400);

  const react = (emoji: string | null, token = b.token) => call('PUT', `/messages/${chat}/${first}/reaction`, { emoji }, token);
  assert.equal((await react('💩')).status, 400);
  assert.equal((await react('❤️', c.token)).status, 404);
  await react('😂');
  assert.deepEqual((await react('❤️')).body.recent[0].reactions, [{ emoji: '❤️', isMine: true }]);
  // A poll for newer messages still brings reactions to older ones.
  const poll = async () => (await call('GET', `/messages/${chat}?after=${answer.id}`, undefined, a.token)).body;
  assert.deepEqual((await poll()).recent[0], { id: first, unsent: false, reactions: [{ emoji: '❤️', isMine: false }] });
  assert.deepEqual((await react(null)).body.recent[0].reactions, []);

  assert.equal((await call('DELETE', `/messages/${chat}/${first}`, undefined, b.token)).status, 403);
  assert.equal((await call('DELETE', `/messages/${chat}/${first}`, undefined, a.token)).status, 200);
  const left = (await call('GET', `/messages/${chat}`, undefined, b.token)).body;
  assert.deepEqual([left.messages[0].kind, left.messages[0].body, left.recent[0].unsent], ['unsent', '', true]);
  assert.equal(left.messages[1].replyTo.body, 'Message unsent');
  assert.equal((await react('❤️')).status, 404);
  // The newest one as well: the other phone hears of it, and the next message gets a new number.
  await call('DELETE', `/messages/${chat}/${answer.id}`, undefined, b.token);
  assert.equal((await poll()).recent[1].unsent, true);
  assert.equal((await send({ body: 'Hi' })).body.message.id > answer.id, true);
});

test('muted people and posts marked not interested stay out of the feeds, but not off the profile', async () => {
  const [a, b] = [await register('Asha'), await register('Bala')];
  await call('POST', `/users/${b.snapname}/follow`, undefined, a.token);
  const add = async (body: string) => (await call('POST', '/posts', { kind: 'text', body }, b.token)).body.post.id as number;
  const [first, second] = [await add('one'), await add('two')];
  const feed = async (scope: string) => (await call('GET', `/posts/feed?scope=${scope}`, undefined, a.token)).body.posts.map((p: { id: number }) => p.id).filter((id: number) => [first, second].includes(id));
  assert.deepEqual(await feed('discover'), [second, first]);
  assert.equal((await call('PUT', `/posts/${first}/hide`, undefined, a.token)).status, 204);
  assert.deepEqual([await feed('following'), await feed('discover')], [[second], [second]]);
  assert.equal((await call('PUT', `/users/${a.snapname}/mute`, undefined, a.token)).status, 400);
  assert.equal((await call('PUT', `/users/${b.snapname}/mute`, undefined, a.token)).body.user.isMuted, true);
  assert.deepEqual([await feed('following'), await feed('discover')], [[], []]);
  assert.equal((await call('GET', `/posts/${second}`, undefined, a.token)).status, 200);
  const { user } = (await call('DELETE', `/users/${b.snapname}/mute`, undefined, a.token)).body;
  assert.deepEqual([user.isMuted, user.isFollowing], [false, true]);
  assert.deepEqual(await feed('following'), [second]);
});

test('reshared posts show on the profile, latest reshare first', async () => {
  const [author, fan, visitor] = [await register('Author'), await register('Fan'), await register('Visitor')];
  const add = async () => (await call('POST', '/posts', { kind: 'text', body: 'Look' }, author.token)).body.post.id as number;
  const [first, second] = [await add(), await add()];
  for (const id of [second, first]) await call('PUT', `/posts/${id}/reshare`, undefined, fan.token);
  const list = async (query = '', token = visitor.token) =>
    (await call('GET', `/users/${fan.snapname}/posts?media=reshared${query}`, undefined, token)).body.posts.map((p: { id: number }) => p.id);
  assert.deepEqual(await list(), [first, second]);
  assert.deepEqual(await list(`&before=${first}`), [second]);
  assert.deepEqual(await list(`&before=${second}`), []);

  // Hidden with the account of the person who reshared, and with the post itself.
  await call('PATCH', '/users/me', { isPrivate: true }, fan.token);
  assert.deepEqual([await list(), await list('', fan.token)], [[], [first, second]]);
  await call('PATCH', '/users/me', { isPrivate: false }, fan.token);
  await call('PUT', `/posts/${first}/archive`, undefined, author.token);
  assert.deepEqual(await list(), [second]);
});

test('short videos watched are counted per person and day, only when watched on the video screen', async () => {
  const [author, fan] = [await register('Author'), await register('Fan')];
  const video = (await call('POST', '/posts', { kind: 'video', mediaUrl: '/uploads/r.mp4', durationMs: 5000 }, author.token)).body.post.id as number;
  const text = (await call('POST', '/posts', { kind: 'text', body: 'Hi' }, author.token)).body.post.id as number;
  const seen = async (token: string) => (await call('GET', '/insights/reels-seen', undefined, token)).body;
  assert.deepEqual(await seen(fan.token), { today: 0, week: 0 });
  for (const [id, reel] of [[video, true], [video, true], [video, false], [text, true]] as const)
    assert.equal((await call('POST', `/posts/${id}/view`, reel ? { reel } : undefined, fan.token)).status, 204);
  assert.deepEqual([await seen(fan.token), await seen(author.token)], [{ today: 2, week: 2 }, { today: 0, week: 0 }]);
});

test('a bio has up to 150 characters', async () => {
  const u = await register('Asha');
  const save = (bio: string) => call('PATCH', '/users/me', { bio }, u.token);
  assert.deepEqual([(await save('अ'.repeat(150))).status, (await save('x'.repeat(151))).status], [200, 400]);
});

test('a mood is on the profile for 24 hours, and only for those who can see the account', async () => {
  const [u, viewer] = [await register('Asha'), await register('Viewer')];
  const save = (body: object) => call('PATCH', '/users/me', body, u.token);
  const seen = async () => (await call('GET', `/users/${u.snapname}`, undefined, viewer.token)).body.user.mood;
  assert.equal((await save({ mood: 'happy' })).body.user.mood, 'happy');
  assert.equal(await seen(), 'happy');
  const { post } = (await call('POST', '/posts', { kind: 'text', body: 'hello' }, u.token)).body;
  assert.equal((await call('GET', `/posts/${post.id}`, undefined, viewer.token)).body.post.authorMood, 'happy');
  await save({ isPrivate: true });
  assert.equal(await seen(), null);
  await save({ isPrivate: false });
  db.prepare('UPDATE users SET mood_at = mood_at - 86400001 WHERE snapname = ?').run(u.snapname);
  assert.equal(await seen(), null);
  await save({ mood: 'chill' });
  assert.equal((await save({ mood: null })).body.user.mood, null);
  assert.equal((await save({ mood: 'hungry-for-likes' })).status, 400);
});
