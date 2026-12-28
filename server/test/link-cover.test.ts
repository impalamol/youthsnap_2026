import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { allowedUrl, fetchLinkPreview, isPublicAddress, parsePreview } from '../src/link-preview.ts';
import { call, register } from './helpers.ts';

test('previews read the title and description from a page', () => {
  assert.deepEqual(
    parsePreview(`<head><title>Plain</title><meta content='A &amp; B &#2358;&#2369;&#2349;' property="og:title"><meta name="description" content="x  y"></head>`),
    { title: 'A & B शुभ', description: 'x y' },
  );
  assert.deepEqual(parsePreview('<title>\n Only title </title>'), { title: 'Only title', description: '' });
  assert.equal(parsePreview('<p>nothing</p>'), null);
});

test('previews never reach internal addresses', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.5', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '2002:7f00:1::', '64:ff9b::7f00:1']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
  for (const url of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:7f00:1]/', 'https://example.com:8080/', 'https://a:b@example.com/', 'file:///etc/passwd', 'nonsense']) {
    assert.equal(allowedUrl(url), null, url);
  }
  assert.equal(allowedUrl('/next', new URL('https://example.com/a'))?.href, 'https://example.com/next');

  // "localhost" is a name, so it is only refused when the connection looks it up.
  let hits = 0;
  const server = createServer((_req, res) => {
    hits++;
    res.setHeader('content-type', 'text/html');
    res.end('<title>Internal</title>');
  }).listen(0);
  await new Promise((r) => server.once('listening', r));
  assert.ok((server.address() as AddressInfo).port);
  assert.equal(await fetchLinkPreview('http://localhost/'), null);
  assert.equal(hits, 0);
  server.close();
});

test('link posts get a preview shortly after posting', async () => {
  const a = await register('Asha');
  const add = async (linkUrl: string) => (await call('POST', '/posts', { kind: 'link', linkUrl }, a.token)).body.post.id;
  const preview = async (id: number) => (await call('GET', `/posts/${id}`, undefined, a.token)).body.post.linkPreview;
  assert.deepEqual(await preview(await add('https://example.com/x')), { title: 'Title of https://example.com/x', description: 'About it' });
  assert.equal(await preview(await add('https://example.com/none')), null);
});

test('cover photos, the nickname question and share counts', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const patch = (body: object) => call('PATCH', '/users/me', body, a.token);
  const covers = [1, 2, 3, 4].map((n) => `/uploads/c${n}.jpg`);
  assert.equal(a.user.askNickname, true);
  assert.deepEqual((await patch({ coverUrls: covers })).body.user.coverUrls, covers);
  assert.deepEqual((await call('GET', `/users/${a.snapname}`, undefined, b.token)).body.user.coverUrls, covers);
  assert.equal((await patch({ coverUrls: [...covers, '/uploads/c5.jpg'] })).status, 400);
  assert.equal((await patch({ coverUrls: ['https://x.example/a.jpg'] })).status, 400);
  assert.deepEqual((await patch({ coverUrls: [] })).body.user.coverUrls, []);
  assert.equal((await patch({ nicknameAsked: true })).body.user.askNickname, false);

  const postId = (await call('POST', '/posts', { kind: 'text', body: 'share me' }, a.token)).body.post.id;
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id;
  for (let i = 0; i < 2; i++) await call('POST', `/messages/${chat}`, { postId }, a.token);
  assert.equal((await call('GET', `/posts/${postId}`, undefined, b.token)).body.post.shareCount, 2);
});
