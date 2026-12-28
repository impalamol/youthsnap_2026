import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

test('stories keep their text and stickers, and refuse bad ones', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  await call('POST', `/users/${a.snapname}/follow`, {}, b.token);
  const make = (overlays?: unknown) => call('POST', '/stories', { mediaUrl: '/uploads/s.jpg', mediaType: 'image', overlays }, a.token);
  const text = { kind: 'text', text: 'शुभ दिवाळी', x: 0.5, y: 0.25, size: 1.5, color: '#FFD23F' };
  assert.equal((await make([text, { kind: 'sticker', text: '🪔', x: 0, y: 1 }])).status, 201);
  assert.equal((await make()).status, 201);

  const seen = (await call('GET', `/stories/user/${a.snapname}`, undefined, b.token)).body.stories;
  assert.deepEqual(seen.map((s: { overlays: unknown }) => s.overlays), [[text, { kind: 'sticker', text: '🪔', x: 0, y: 1, size: 1, color: '#FFFFFF' }], []]);

  for (const bad of [{ x: 1.2 }, { size: 9 }, { color: 'red' }, { text: ' ' }, { text: 'x'.repeat(101) }, { kind: 'link' }]) {
    assert.equal((await make([{ ...text, ...bad }])).status, 400, JSON.stringify(bad));
  }
  assert.equal((await make(Array(11).fill(text))).status, 400);
});
