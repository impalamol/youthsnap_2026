import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

test('SnapForU: topics, groups, trending and new', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const add = async (body: string, topic?: string) => (await call('POST', '/posts', { kind: 'text', body, topic }, a.token)).body.post?.id as number;
  const [phone, laptop, car] = [await add('Phone', 'mobiles'), await add('Laptop', 'laptops'), await add('Car', 'cars')];
  await add('No topic');
  assert.equal((await call('POST', '/posts', { kind: 'text', body: 'x', topic: 'tech' }, a.token)).status, 400);

  const list = async (query: string, token = b.token) => (await call('GET', `/posts/foryou?${query}`, undefined, token)).body.posts.map((p: { id: number }) => p.id);
  assert.deepEqual(await list('topic=tech&sort=new'), [laptop, phone]);
  assert.deepEqual(await list(`topic=tech&sort=new&before=${laptop}`), [phone]);
  assert.deepEqual(await list('topic=cars&sort=new'), [car]);
  assert.equal((await call('GET', '/posts/foryou?topic=constructor', undefined, b.token)).status, 400);

  assert.deepEqual(await list('topic=tech'), []);
  assert.equal((await call('POST', `/posts/${phone}/view`, {}, b.token)).status < 300, true);
  assert.deepEqual(await list('topic=tech'), [phone]);
  assert.deepEqual(await list('topic=cars'), []);

  await call('POST', `/users/${b.snapname}/block`, {}, a.token);
  assert.deepEqual(await list('topic=tech&sort=new'), []);
  assert.deepEqual(await list('topic=tech'), []);
});
