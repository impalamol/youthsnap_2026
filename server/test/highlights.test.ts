import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const story = async (u: User, n = 1) =>
  (await call('POST', '/stories', { mediaUrl: `/uploads/s${n}.jpg`, mediaType: 'image' }, u.token)).body.story.id as number;
const expire = (id: number) => db.prepare("UPDATE stories SET expires_at = datetime('now', '-1 hour') WHERE id = ?").run(id);
const of = async (u: User, viewer: User) => (await call('GET', `/stories/highlights/user/${u.snapname}`, undefined, viewer.token)).body.highlights;

test('highlights keep expired stories on the profile, and follow account privacy', async () => {
  const [a, stranger, blocked] = [await register('Asha'), await register('Stranger'), await register('Blocked')];
  const [kept, other] = [await story(a, 1), await story(a, 2)];
  expire(kept);
  expire(other);
  await call('POST', `/users/${blocked.snapname}/block`, {}, a.token);
  assert.deepEqual((await call('GET', '/stories/archive', undefined, a.token)).body.stories.map((s: { id: number }) => s.id), [other, kept]);

  const made = await call('POST', '/stories/highlights', { title: 'Goa', storyIds: [kept] }, a.token);
  assert.equal(made.status, 201);
  const id = made.body.highlight.id;
  assert.deepEqual(await of(a, stranger), [{ id, title: 'Goa', count: 1, coverUrl: '/uploads/s1.jpg' }]);
  const opened = await call('GET', `/stories/highlights/${id}`, undefined, stranger.token);
  assert.deepEqual(opened.body.stories.map((s: { id: number }) => s.id), [kept]);
  assert.equal((await call('PUT', `/stories/${kept}/like`, {}, stranger.token)).status, 200);
  // An expired story outside highlights stays gone, and highlights don't bring stories back to the tray.
  assert.equal((await call('PUT', `/stories/${other}/like`, {}, stranger.token)).status, 404);
  assert.deepEqual((await call('GET', '/stories', undefined, a.token)).body.tray, []);
  assert.equal((await call('GET', `/stories/highlights/${id}`, undefined, blocked.token)).status, 404);
  assert.equal((await call('PUT', `/stories/${kept}/like`, {}, blocked.token)).status, 404);

  await call('PATCH', '/users/me', { isPrivate: true }, a.token);
  assert.deepEqual(await of(a, stranger), []);
  assert.equal((await call('GET', `/stories/highlights/${id}`, undefined, stranger.token)).status, 404);
  assert.equal((await call('POST', `/stories/${kept}/comments`, { body: 'x' }, stranger.token)).status, 404);
  assert.equal((await of(a, a)).length, 1);
});

test('only the author can make, change or delete highlights, from their own stories', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const [mine, second, theirs] = [await story(a, 1), await story(a, 2), await story(b, 3)];
  const make = (storyIds: number[], title = 'Trip') => call('POST', '/stories/highlights', { title, storyIds }, a.token);
  assert.equal((await make([theirs])).status, 400);
  assert.equal((await make([])).status, 400);
  assert.equal((await make([mine], ' ')).status, 400);
  assert.equal((await of(a, a)).length, 0); // a refused highlight leaves nothing behind

  const id = (await make([mine, theirs])).body.highlight.id;
  assert.equal((await of(a, b))[0].count, 1);
  const url = `/stories/highlights/${id}`;
  assert.equal((await call('PUT', url, { title: 'Hacked', storyIds: [theirs] }, b.token)).status, 404);
  assert.equal((await call('DELETE', url, undefined, b.token)).status, 404);
  assert.equal((await call('PUT', url, { title: 'New', storyIds: [mine, second] }, a.token)).body.highlight.count, 2);
  // The author can delete a highlight and keep its stories.
  const other = (await make([second], 'Other')).body.highlight.id;
  assert.equal((await call('DELETE', `/stories/highlights/${other}`, undefined, a.token)).status, 204);
  assert.deepEqual((await of(a, b)).map((h: { id: number }) => h.id), [id]);
  // A highlight goes away with the last of its stories.
  for (const s of [mine, second]) await call('DELETE', `/stories/${s}`, undefined, a.token);
  assert.deepEqual(await of(a, b), []);
  assert.equal((await call('GET', url, undefined, a.token)).status, 404);
});
