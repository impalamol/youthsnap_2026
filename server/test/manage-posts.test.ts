import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

type Post = { id: number; pinned: boolean };
const make = async (token: string, body = 'hello') => (await call('POST', '/posts', { kind: 'text', body }, token)).body.post.id as number;
const list = async (path: string, token: string) => ((await call('GET', path, undefined, token)).body.posts as Post[]).map((p) => p.id);

test('editing changes the text and hashtags, only for the author', async () => {
  const [a, b] = [await register('Editor'), await register('Other')];
  const id = await make(a.token, 'first #oldtag');
  assert.equal((await call('PATCH', `/posts/${id}`, { body: 'hacked' }, b.token)).status, 403);
  assert.equal((await call('PATCH', `/posts/${id}`, { body: '  ' }, a.token)).status, 400);
  const { post } = (await call('PATCH', `/posts/${id}`, { title: 'New', body: 'second #newtag' }, a.token)).body;
  assert.deepEqual([post.title, post.body, post.edited], ['New', 'second #newtag', true]);
  assert.deepEqual(await list('/posts/hashtag/oldtag', b.token), []);
  assert.deepEqual(await list('/posts/hashtag/newtag', b.token), [id]);
});

test('up to 3 pinned posts lead the profile and never repeat on later pages', async () => {
  const [a, b] = [await register('Pinner'), await register('Other')];
  const ids: number[] = [];
  for (let i = 0; i < 5; i++) ids.push(await make(a.token));
  assert.equal((await call('PUT', `/posts/${ids[0]}/pin`, {}, b.token)).status, 403);
  for (const i of [0, 1, 2]) assert.equal((await call('PUT', `/posts/${ids[i]}/pin`, {}, a.token)).status, 200);
  assert.equal((await call('PUT', `/posts/${ids[3]}/pin`, {}, a.token)).status, 400);
  const url = `/users/${a.snapname}/posts`;
  assert.deepEqual(await list(url, b.token), [ids[2], ids[1], ids[0], ids[4], ids[3]]);
  assert.deepEqual(await list(`${url}?before=${ids[4]}`, b.token), [ids[3]]);
  await call('DELETE', `/posts/${ids[0]}/pin`, undefined, a.token);
  assert.deepEqual(await list(url, b.token), [ids[2], ids[1], ids[4], ids[3], ids[0]]);
});

test('archived posts disappear for everyone, and come back with their likes', async () => {
  const [a, b] = [await register('Archiver'), await register('Fan')];
  const id = await make(a.token, 'keep me #archtag');
  await call('POST', `/posts/${id}/react`, { value: 1 }, b.token);
  assert.equal((await call('PUT', `/posts/${id}/archive`, {}, b.token)).status, 403);
  await call('PUT', `/posts/${id}/archive`, {}, a.token);

  assert.equal((await call('GET', `/posts/${id}`, undefined, b.token)).status, 404);
  for (const token of [a.token, b.token]) {
    assert.deepEqual(await list(`/users/${a.snapname}/posts`, token), []);
    assert.deepEqual(await list('/posts/hashtag/archtag', token), []);
    assert.ok(!(await list('/posts/feed?scope=discover', token)).includes(id));
  }
  assert.equal((await call('GET', `/users/${a.snapname}`, undefined, b.token)).body.user.posts, 0);
  assert.deepEqual(await list('/posts/archived', a.token), [id]);
  assert.deepEqual(await list('/posts/archived', b.token), []);
  assert.equal((await call('GET', `/posts/${id}`, undefined, a.token)).body.post.archived, true);
  assert.equal((await call('PUT', `/posts/${id}/pin`, {}, a.token)).status, 400);

  await call('DELETE', `/posts/${id}/archive`, undefined, a.token);
  assert.equal((await call('GET', `/posts/${id}`, undefined, b.token)).body.post.likes, 1);
});
