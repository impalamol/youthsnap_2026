import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const tag = (u: User, isPrivate = false) => ({ snapname: u.snapname, isPrivate });
const add = (u: User, tags: object[]) => call('POST', '/posts', { kind: 'text', body: 'hi', tags }, u.token);
const follow = (a: User, b: User) => call('POST', `/users/${b.snapname}/follow`, {}, a.token);
const tagsSeen = async (id: number, u: User) =>
  (await call('GET', `/posts/${id}`, undefined, u.token)).body.post.tags.map((x: { user: { snapname: string } }) => x.user.snapname);
const taggedOn = async (u: User, viewer: User) =>
  (await call('GET', `/users/${u.snapname}/posts?media=tagged`, undefined, viewer.token)).body.posts.map((p: { id: number }) => p.id);

test('public tags show to everyone and on the profile; private tags only to the two people', async () => {
  const [a, pub, priv, other] = [await register('Asha'), await register('Pub'), await register('Priv'), await register('Other')];
  const made = await add(a, [tag(pub), tag(priv, true)]);
  assert.equal(made.status, 201);
  const id = made.body.post.id;
  assert.deepEqual(await tagsSeen(id, a), [pub.snapname, priv.snapname]);
  assert.deepEqual(await tagsSeen(id, priv), [pub.snapname, priv.snapname]);
  assert.deepEqual(await tagsSeen(id, pub), [pub.snapname]);
  assert.deepEqual(await tagsSeen(id, other), [pub.snapname]);
  assert.deepEqual(await taggedOn(pub, other), [id]);
  assert.deepEqual(await taggedOn(priv, other), []);
  for (const u of [pub, priv]) {
    const [n] = (await call('GET', '/notifications', undefined, u.token)).body.notifications;
    assert.deepEqual([n.type, n.entityId], ['tag', id]);
  }

  // The tagged person can leave; the author can change the rest.
  assert.deepEqual((await call('DELETE', `/posts/${id}/tags/me`, undefined, pub.token)).body.post.tags, []);
  assert.deepEqual(await taggedOn(pub, other), []);
  assert.equal((await call('PUT', `/posts/${id}/tags`, { tags: [] }, other.token)).status, 403);
  assert.equal((await call('PUT', `/posts/${id}/tags`, { tags: [tag(other)] }, a.token)).status, 200);
  assert.deepEqual(await tagsSeen(id, a), [other.snapname]);
});

test('tag permission, blocks and private accounts are respected', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const teen = await register('Teen', yearsAgo(15));
  const setting = (u: User, tagPermission: string) => call('PATCH', '/users/me', { tagPermission }, u.token);
  assert.equal((await add(a, [tag(a)])).status, 400); // yourself
  assert.equal((await add(a, [{ snapname: 'nobody.here' }])).status, 400);

  await setting(b, 'following');
  assert.equal((await add(a, [tag(b)])).status, 400);
  await follow(b, a);
  const kept = await add(a, [tag(b)]);
  assert.equal(kept.status, 201);
  await setting(b, 'nobody');
  assert.equal((await add(a, [tag(b)])).status, 400);
  // Existing tags survive an edit of the others.
  assert.equal((await call('PUT', `/posts/${kept.body.post.id}/tags`, { tags: [tag(b, true)] }, a.token)).status, 200);

  // Teens: only by people they follow, even if they ask for everyone.
  assert.equal((await setting(teen, 'everyone')).body.user.tagPermission, 'following');
  assert.equal((await add(a, [tag(teen)])).status, 400);
  await follow(teen, a);
  assert.equal((await add(a, [tag(teen)])).status, 201);

  // A private author can only tag people who can open the post.
  const c = await register('Chitra');
  await call('PATCH', '/users/me', { isPrivate: true }, a.token);
  assert.equal((await add(a, [tag(c)])).status, 400);
  await call('PATCH', '/users/me', { isPrivate: false }, a.token);
  await call('POST', `/users/${a.snapname}/block`, {}, c.token);
  assert.equal((await add(a, [tag(c)])).status, 400);
});

test('a private account’s tagged posts stay private, and so does a private author’s post', async () => {
  const [a, b, other] = [await register('Asha'), await register('Bina'), await register('Other')];
  const id = (await add(a, [tag(b)])).body.post.id;
  assert.deepEqual(await taggedOn(b, other), [id]);
  await call('PATCH', '/users/me', { isPrivate: true }, b.token);
  assert.deepEqual(await taggedOn(b, other), []);
  await call('PATCH', '/users/me', { isPrivate: false }, b.token);
  await call('PATCH', '/users/me', { isPrivate: true }, a.token);
  assert.deepEqual(await taggedOn(b, other), []);
});

test('tag groups belong to their owner and hold only people who can be tagged', async () => {
  const [a, b, c, no] = [await register('Asha'), await register('Bina'), await register('Chitra'), await register('No')];
  await call('PATCH', '/users/me', { tagPermission: 'nobody' }, no.token);
  const group = (members: string[], name = 'Friends') => call('POST', '/tags/groups', { name, members }, a.token);
  assert.equal((await group([no.snapname])).status, 400);
  assert.equal((await call('GET', '/tags/groups', undefined, a.token)).body.groups.length, 0);
  const made = (await group([b.snapname, c.snapname, b.snapname])).body.group;
  assert.equal(made.members.length, 2);
  const url = `/tags/groups/${made.id}`;
  assert.equal((await call('PUT', url, { name: 'Mine', members: [] }, b.token)).status, 404);
  assert.equal((await call('DELETE', url, undefined, b.token)).status, 404);
  await call('POST', `/users/${a.snapname}/block`, {}, c.token);
  assert.deepEqual((await call('GET', '/tags/groups', undefined, a.token)).body.groups[0].members.map((u: { snapname: string }) => u.snapname), [b.snapname]);
  assert.equal((await call('PUT', url, { name: 'Best', members: [b.snapname] }, a.token)).body.group.name, 'Best');
  assert.equal((await call('DELETE', url, undefined, a.token)).status, 204);

  const names = async (q: string) => (await call('GET', `/tags/people?q=${q}`, undefined, a.token)).body.users.map((u: { snapname: string }) => u.snapname);
  assert.deepEqual(await names(''), []);
  assert.deepEqual(await names(b.snapname), [b.snapname]);
  assert.deepEqual(await names(no.snapname), []);
  assert.deepEqual(await names('%25'), []);
});
