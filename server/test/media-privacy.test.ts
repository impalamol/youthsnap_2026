import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base, call, db, register } from './helpers.ts';

const SECRET = 'GPS 18.5204 73.8567';
const u16 = (n: number) => Buffer.from([n >> 8, n & 255]);
const u32 = (n: number) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const text = (s: string) => Buffer.from(s, 'latin1');
const segment = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), u16(body.length + 2), body]);

async function upload(token: string, type: string, data: Buffer) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(data)], { type }), 'x');
  const res = await fetch(`${base}/uploads`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  const body = (await res.json()) as { url: string };
  return { status: res.status, file: res.ok ? Buffer.from(await (await fetch(base + body.url)).arrayBuffer()) : null };
}

test('uploads lose the place they were taken but keep the picture', async () => {
  const { token } = await register();
  // Orientation 6 (rotated), then text standing in for the location.
  const tiff = Buffer.concat([text('II'), Buffer.from([42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]), text(SECRET)]);
  const icc = segment(0xe2, text('ICC_PROFILE\0colours'));
  const scan = Buffer.concat([segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4])]);
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe1, Buffer.concat([text('Exif\0\0'), tiff])),
    segment(0xe1, text(`http://ns.adobe.com/xap/1.0/\0${SECRET}`)),
    segment(0xed, text(`Photoshop ${SECRET}`)),
    icc,
    scan,
    Buffer.from([0xff, 0xd9]),
    text(`hidden clip ${SECRET}`),
  ]);
  const photo = (await upload(token, 'image/jpeg', jpeg)).file!;
  assert.ok(!photo.includes(SECRET));
  assert.ok(photo.includes(icc) && photo.includes(scan));
  assert.ok(photo.includes(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6])), 'still says it is rotated');
  // The sender can't get around it by naming another type.
  assert.ok(!(await upload(token, 'image/png', jpeg)).file!.includes(SECRET));
  assert.equal((await upload(token, 'image/jpeg', jpeg.subarray(0, 60))).status, 400);

  const chunk = (type: string, data: Buffer) => Buffer.concat([u32(data.length), text(type), data, u32(0)]);
  const png = Buffer.concat([Buffer.from([0x89]), text('PNG\r\n\x1a\n'), chunk('IHDR', Buffer.alloc(13)), chunk('eXIf', text(SECRET)), chunk('iTXt', text(SECRET)), chunk('IDAT', text('pixels')), chunk('IEND', Buffer.alloc(0))]);
  const cleanPng = (await upload(token, 'image/png', png)).file!;
  assert.ok(!cleanPng.includes(SECRET) && cleanPng.includes('pixels') && cleanPng.includes('IEND'));

  const box = (type: string, ...parts: Buffer[]) => Buffer.concat([u32(8 + parts.reduce((n, p) => n + p.length, 0)), text(type), ...parts]);
  const mp4 = Buffer.concat([box('ftyp', text('isom0000')), box('mdat', text('frames')), box('moov', box('mvhd', text('header')), box('trak', box('udta', text(SECRET)), box('mdia', text('media'))), box('udta', text(SECRET)), box('meta', text(SECRET)))]);
  const video = (await upload(token, 'video/mp4', mp4)).file!;
  assert.equal(video.length, mp4.length);
  assert.ok(!video.includes(SECRET) && video.includes('frames') && video.includes('header') && video.includes('media'));
});

test('feedback is saved, needs a login and goes with the account', async () => {
  const a = await register();
  assert.equal((await call('POST', '/feedback', { message: 'The camera button does nothing' })).status, 401);
  assert.equal((await call('POST', '/feedback', { message: 'bug' }, a.token)).status, 400);
  assert.equal((await call('POST', '/feedback', { message: 'The camera button does nothing', device: 'Android 15' }, a.token)).status, 201);
  const count = () => (db.prepare('SELECT COUNT(*) n FROM feedback').get() as { n: number }).n;
  assert.equal(count(), 1);
  assert.equal((await call('POST', '/users/me/delete', { password: 'secret123' }, a.token)).status, 204);
  assert.equal(count(), 0);
});
