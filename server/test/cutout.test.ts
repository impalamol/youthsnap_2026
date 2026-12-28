import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { keepPerson, makeCutouts } from '../src/cutout.ts';
import { call, db, register } from './helpers.ts';

const W = 40;
const H = 40;
/** A mask with the given rectangles [x, y, width, height] filled. */
const mask = (...parts: [number, number, number, number][]) => {
  const m = new Uint8Array(W * H);
  for (const [x, y, w, h] of parts) for (let j = y; j < y + h; j++) m.fill(255, j * W + x, j * W + x + w);
  return m;
};

test('only one clear person in one piece is cut out', () => {
  const person = mask([10, 8, 20, 32], [2, 2, 2, 2]);
  assert.equal(keepPerson(person, W, H), true);
  assert.deepEqual([person[3 * W + 3], person[20 * W + 20]], [0, 255]); // the loose bit is gone
  assert.equal(keepPerson(mask([0, 0, 40, 40]), W, H), false); // everything
  assert.equal(keepPerson(mask([18, 36, 4, 4]), W, H), false); // too small
  assert.equal(keepPerson(mask([2, 5, 15, 35], [25, 5, 10, 35]), W, H), false); // in pieces
  assert.equal(keepPerson(mask([10, 4, 20, 25]), W, H), false); // floating
  assert.equal(keepPerson(new Uint8Array(W * H).fill(120), W, H), false); // unsure
});

test('the cutout belongs to one profile picture and goes away with it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-cut-'));
  for (const f of ['one.jpg', 'two.jpg', 'none.jpg']) writeFileSync(join(dir, f), f);
  const cut = async (path: string) => (path.endsWith('none.jpg') ? null : Buffer.from('cut'));
  const [a, viewer] = [await register('Asha'), await register('Vani')];
  for (let i = 0; i < 2; i++) await call('POST', '/posts', { kind: 'video', mediaUrl: '/uploads/v.mp4', durationMs: 5000 }, a.token);
  const photo = (avatarUrl: string | null) => call('PATCH', '/users/me', { avatarUrl }, a.token);
  const shown = async () => (await call('GET', '/famebox', undefined, viewer.token)).body.frame.cutout as string | null;
  const file = (url: string) => existsSync(join(dir, basename(url)));

  await photo('/uploads/one.jpg');
  assert.equal(await shown(), null); // not made yet
  await makeCutouts(db, dir, cut);
  const first = (await shown())!;
  assert.ok(first.endsWith('.webp') && file(first));

  await photo('/uploads/two.jpg');
  assert.equal(await shown(), null); // never the old picture
  await makeCutouts(db, dir, cut);
  const second = (await shown())!;
  assert.deepEqual([file(first), file(second), second !== first], [false, true, true]);

  await photo('/uploads/none.jpg'); // no clear person
  await makeCutouts(db, dir, cut);
  assert.deepEqual([await shown(), file(second)], [null, false]);
  await photo(null);
  await makeCutouts(db, dir, async () => assert.fail('nothing to cut'));
  assert.equal(await shown(), null);
});
