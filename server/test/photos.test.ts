import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register } from './helpers.ts';

const photo = (n: number) => ({ url: `/uploads/p${n}.jpg`, aspect: 0.8 });
type Posts = { posts: { id: number }[] };
const ids = (r: { body: Posts }) => r.body.posts.map((p) => p.id);

test('multi-photo posts keep order, use the first as cover, and stop at 10', async () => {
  const a = await register('Photo');
  const created = await call('POST', '/posts', { kind: 'photo', photos: [photo(1), photo(2), photo(3)] }, a.token);
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.post.photos, [photo(1), photo(2), photo(3)]);
  assert.equal(created.body.post.mediaUrl, '/uploads/p1.jpg');

  const many = Array.from({ length: 11 }, (_, i) => photo(i));
  assert.equal((await call('POST', '/posts', { kind: 'photo', photos: many }, a.token)).status, 400);
  assert.equal((await call('POST', '/posts', { kind: 'photo', photos: [] }, a.token)).status, 400);
  assert.equal((await call('POST', '/posts', { kind: 'photo' }, a.token)).status, 400);
  assert.equal((await call('POST', '/posts', { kind: 'photo', photos: [{ url: 'https://x.example/a.jpg', aspect: 1 }] }, a.token)).status, 400);

  // Posts made before multi-photo support still show their photo.
  db.prepare('DELETE FROM post_photos WHERE post_id = ?').run(created.body.post.id);
  const old = await call('GET', `/posts/${created.body.post.id}`, undefined, a.token);
  assert.deepEqual(old.body.post.photos, [{ url: '/uploads/p1.jpg', aspect: 1 }]);
});

test('profile grid filters by media; explore hides followed, own and blocked posts', async () => {
  const [me, other, blocked] = [await register('Viewer'), await register('Other'), await register('Blocked')];
  const add = async (token: string, body: object) => (await call('POST', '/posts', body, token)).body.post.id as number;
  const text = await add(other.token, { kind: 'text', body: 'hi' });
  const pic = await add(other.token, { kind: 'photo', photos: [photo(1)] });
  const clip = await add(other.token, { kind: 'video', mediaUrl: '/uploads/v.mp4', durationMs: 5000 });
  const mine = await add(me.token, { kind: 'photo', photos: [photo(1)] });
  const hidden = await add(blocked.token, { kind: 'photo', photos: [photo(1)] });
  await call('POST', `/users/${blocked.snapname}/block`, {}, me.token);

  const grid = (q: string) => call('GET', `/users/${other.snapname}/posts${q}`, undefined, me.token);
  assert.deepEqual(ids(await grid('')), [clip, pic, text]);
  assert.deepEqual(ids(await grid('?media=all')), [clip, pic]);
  assert.deepEqual(ids(await grid('?media=video')), [clip]);

  const explore = ids(await call('GET', '/posts/explore', undefined, me.token));
  assert.ok(explore.includes(pic) && explore.includes(clip));
  assert.ok(!explore.includes(text) && !explore.includes(mine) && !explore.includes(hidden));
  await call('POST', `/users/${other.snapname}/follow`, {}, me.token);
  assert.ok(!ids(await call('GET', '/posts/explore', undefined, me.token)).includes(pic));
});
