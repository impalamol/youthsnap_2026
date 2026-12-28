import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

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
