import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { mediaLinks } from '../src/media-links.ts';
import { cleanSmallPhotos } from '../src/small-photos.ts';

test('photos come in smaller sizes, only with a signed link and only while they exist', async (t) => {
  const uploadDir = mkdtempSync(join(tmpdir(), 'ys-'));
  const noise = Buffer.from(Array.from({ length: 1600 * 1200 * 3 }, (_, i) => (i * 7919) % 251));
  await sharp(noise, { raw: { width: 1600, height: 1200, channels: 3 } }).withMetadata({ orientation: 6 }).jpeg().toFile(join(uploadDir, 'big.jpg'));
  const db = openDb(':memory:');
  const server = createApp(db, { uploadDir, signMedia: true, sendOtp: () => {} }).listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const link = base + mediaLinks(db).sign('/uploads/big.jpg');
  const load = async (url: string) => {
    const res = await fetch(url);
    return { status: res.status, type: res.headers.get('content-type'), data: Buffer.from(await res.arrayBuffer()) };
  };

  const all = await Promise.all([1, 2, 3].map(() => load(`${link}&w=400`))); // at the same moment, made once
  const { width, height } = await sharp(all[0].data).metadata();
  assert.deepEqual([all.map((x) => x.status), all[0].type, width, height], [[200, 200, 200], 'image/webp', 400, 533]); // upright
  const full = await load(link);
  assert.ok(all[0].data.length < full.data.length / 4);
  assert.equal((await load(`${link}&w=5000`)).data.length, full.data.length); // other sizes aren't made
  assert.equal((await load(`${base}/uploads/big.jpg?w=400`)).status, 403);

  rmSync(join(uploadDir, 'big.jpg'));
  assert.equal((await load(`${link}&w=400`)).status, 404);
  assert.equal(readdirSync(`${uploadDir}-small`).length, 1);
  await cleanSmallPhotos(uploadDir);
  assert.equal(readdirSync(`${uploadDir}-small`).length, 0);
  assert.ok(existsSync(uploadDir));
});
