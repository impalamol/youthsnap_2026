import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

test('sending a message does not mark one you have not loaded as read', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id;
  const say = async (u: typeof a, body: string) => (await call('POST', `/messages/${chat}`, { body }, u.token)).body.message.id;
  const first = await say(a, 'hi');
  await call('GET', `/messages/${chat}`, undefined, b.token);
  const missed = await say(a, 'are you there?');
  const own = await say(b, 'hello');
  assert.equal((await call('GET', '/messages/unread', undefined, b.token)).body.unread, 1);
  assert.equal((await call('GET', `/messages/${chat}`, undefined, a.token)).body.conversation.seenUpTo, first);
  const poll = (await call('GET', `/messages/${chat}?after=${first}`, undefined, b.token)).body.messages;
  assert.deepEqual(poll.map((m: { id: number }) => m.id), [missed, own]);
  assert.equal((await call('GET', '/messages/unread', undefined, b.token)).body.unread, 0);
});

test('a highlight goes away with its last story, and the archive has pages', async () => {
  const a = await register('Asha');
  const story = async () => (await call('POST', '/stories', { mediaUrl: '/uploads/s.jpg', mediaType: 'image' }, a.token)).body.story.id;
  const ids: number[] = [];
  for (let i = 0; i < 62; i++) ids.push(await story());
  const page = async (q = '') => (await call('GET', `/stories/archive${q}`, undefined, a.token)).body.stories.map((s: { id: number }) => s.id);
  const first = await page();
  assert.equal(first.length, 60);
  assert.deepEqual(await page(`?before=${first.at(-1)}`), [ids[1], ids[0]]);

  const h = (await call('POST', '/stories/highlights', { title: 'Goa', storyIds: [ids[0]] }, a.token)).body.highlight.id;
  assert.equal((await call('DELETE', `/stories/${ids[0]}`, undefined, a.token)).status, 204);
  assert.equal((await call('GET', `/stories/highlights/${h}`, undefined, a.token)).status, 404);
});
