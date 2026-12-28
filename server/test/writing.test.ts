import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

test('a poem needs two lines and is answered in poetry', async () => {
  const poet = await register('Poet');
  const reader = await register('Reader');
  const poem = { kind: 'text', format: 'poem', body: 'दोन ओळी\nपावसाच्या #कविता' };
  assert.equal((await call('POST', '/posts', { ...poem, body: 'one line' }, poet.token)).status, 400);
  assert.equal((await call('POST', '/posts', { ...poem, body: 'one line\n\n  ' }, poet.token)).status, 400);
  assert.equal((await call('POST', '/posts', { ...poem, kind: 'dare' }, poet.token)).status, 400);
  const { post } = (await call('POST', '/posts', poem, poet.token)).body;
  assert.equal(post.format, 'poem');
  assert.equal(post.body, poem.body);

  const comment = (body: string, parentId?: number) => call('POST', `/posts/${post.id}/comments`, { body, parentId }, reader.token);
  assert.match((await comment('nice')).body.error, /poetry/);
  const verse = await comment('थेंब थेंब\nमनात माझ्या');
  assert.equal(verse.status, 201);
  assert.equal((await comment('thank you', verse.body.id)).status, 201);
  assert.equal((await call('PATCH', `/posts/${post.id}`, { title: '', body: 'one line' }, poet.token)).status, 400);
});

test('a blog has a title and long text, is shortened in lists and earns credits', async () => {
  const writer = await register('Writer');
  const body = 'शब्द '.repeat(3900).trim();
  const blog = { kind: 'text', format: 'blog', title: 'My trek', body };
  assert.equal((await call('POST', '/posts', { ...blog, title: undefined }, writer.token)).status, 400);
  assert.equal((await call('POST', '/posts', { ...blog, body: '' }, writer.token)).status, 400);
  assert.equal((await call('POST', '/posts', { ...blog, body: 'a'.repeat(20_001) }, writer.token)).status, 400);
  assert.equal((await call('POST', '/posts', { ...blog, kind: 'dare' }, writer.token)).status, 400);
  assert.equal((await call('POST', '/posts', { kind: 'text', body: 'a'.repeat(2001) }, writer.token)).status, 400);

  const { post } = (await call('POST', '/posts', blog, writer.token)).body;
  assert.equal(post.body, body);
  assert.equal(post.readMinutes, 20);
  const listed = (await call('GET', '/posts/feed', undefined, writer.token)).body.posts.find((p: { id: number }) => p.id === post.id);
  assert.ok(listed.body.length <= 401 && listed.body.endsWith('शब्द…'));
  assert.equal(listed.readMinutes, 20);
  assert.equal((await call('GET', `/posts/${post.id}`, undefined, writer.token)).body.post.body, body);

  const covered = await call('POST', '/posts', { ...blog, kind: 'photo', photos: [{ url: '/uploads/a.jpg', aspect: 1.5 }] }, writer.token);
  assert.equal(covered.status, 201);
  assert.equal((await call('PATCH', `/posts/${post.id}`, { title: 'New', body: `${body} end` }, writer.token)).status, 200);
  assert.equal((await call('PATCH', `/posts/${post.id}`, { title: '', body }, writer.token)).status, 400);

  // A blog with a cover photo counts once, as a blog.
  const { earned } = (await call('GET', '/insights/achievements', undefined, writer.token)).body;
  const by = Object.fromEntries(earned.map((e: { label: string; count: number; each: number }) => [e.label, [e.count, e.each]]));
  assert.deepEqual(by.Blogs, [2, 30]);
  assert.equal(by['Photo posts'][0], 0);
});

test('audio posts need a recording, its length and a title', async () => {
  const a = await register('Asha');
  const audio = { kind: 'text', format: 'audio', title: 'My first song', mediaUrl: '/uploads/a.m4a', durationMs: 61_000 };
  const add = (change: object) => call('POST', '/posts', { ...audio, ...change }, a.token);
  for (const bad of [{ title: '' }, { mediaUrl: undefined }, { mediaUrl: '/uploads/a.jpg' }, { durationMs: undefined }, { durationMs: 200_000 }, { kind: 'photo' }]) {
    assert.equal((await add(bad)).status, 400, JSON.stringify(bad));
  }
  const { post } = (await add({})).body;
  assert.deepEqual([post.format, post.mediaUrl, post.durationMs, post.body], ['audio', '/uploads/a.m4a', 61_000, '']);
  assert.equal((await call('PATCH', `/posts/${post.id}`, { title: '', body: 'x' }, a.token)).status, 400);
  assert.equal((await call('PATCH', `/posts/${post.id}`, { title: 'My second song', body: '' }, a.token)).body.post.title, 'My second song');
});
