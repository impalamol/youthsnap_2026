import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { mediaLinks } from '../src/media-links.ts';
import { UPLOAD_COLUMNS, removeOldFiles } from '../src/old-files.ts';
import { cleanSmallPhotos } from '../src/small-photos.ts';
import { call, db, register, yearsAgo, settle } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const makeAdmin = async () => {
  const u = await register('Boss');
  db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(u.snapname);
  return u;
};
const write = async (u: User, body: string) => (await call('POST', '/posts', { kind: 'text', body }, u.token)).body.post.id as number;
const report = (u: User, targetType: string, targetId: number, reason = 'Rude') => call('POST', '/reports', { targetType, targetId, reason }, u.token);

test('every column with a file link is known to the clean-up', () => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  const columns = tables.flatMap(({ name }) => (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => `${name}.${c.name}`));
  const files = columns.filter((c) => /(url|media|photo|cutout|banner|cover|file|image|avatar)/.test(c.split('.')[1]));
  const known = UPLOAD_COLUMNS.map(([table, column]) => `${table}.${column}`);
  // Not files of ours: links people wrote, kinds, shapes, and the picture a cutout was made of (it is somebody's avatar).
  const others = ['posts.link_url', 'posts.media_aspect', 'stories.media_type', 'challenges.media_type', 'famebox.cutout_from', 'users.cover_urls', 'old_files.url', 'upload_owners.url'];
  assert.deepEqual(files.filter((c) => !known.includes(c as never) && !others.includes(c)), []);
});

test('a banner for a coming day is kept', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-'));
  writeFileSync(join(dir, 'banner.jpg'), 'x');
  db.prepare("UPDATE special_days SET banner_url = '/uploads/banner.jpg' WHERE id = (SELECT MIN(id) FROM special_days)").run();
  db.exec("INSERT INTO old_files VALUES ('/uploads/banner.jpg', datetime('now', '-1 day'))");
  await removeOldFiles(db, dir);
  assert.ok(existsSync(join(dir, 'banner.jpg')));
});

test('a report never moves on to somebody else’s post, and stays when the reporter leaves', async () => {
  const [bad, good, reporter, boss] = [await register('Bad'), await register('Good'), await register('Rita'), await makeAdmin()];
  const id = await write(bad, 'Ugly words');
  assert.equal((await report(reporter, 'post', id)).status, 201);
  await call('DELETE', `/posts/${id}`, undefined, bad.token);
  assert.equal(await write(good, 'Lovely day'), id); // the number is given again
  assert.equal((await report(reporter, 'post', id, 'By mistake')).status, 201);
  await call('POST', '/users/me/delete', { password: 'secret123' }, reporter.token);

  const list = async () => (await call('GET', '/admin/reports', undefined, boss.token)).body.reports.filter((x: { id: number; type: string }) => x.type === 'post' && x.id === id);
  const first = (await list()).find((x: { gone: number }) => x.gone);
  assert.deepEqual([(await list()).length, first.author.snapname, first.evidence[0].text], [2, bad.snapname, 'Ugly words']);
  const resolve = (body: { action: string; gone?: number }) => settle(boss.token, { type: 'post', id, ...body });
  assert.equal((await resolve({ action: 'remove', gone: first.gone })).status, 404);
  assert.equal((await resolve({ action: 'suspend', gone: first.gone })).status, 200);
  assert.equal((await resolve({ action: 'suspend', gone: first.gone })).status, 409); // another admin was faster
  assert.equal((await call('GET', `/posts/${id}`, undefined, good.token)).status, 200);
  const suspended = (await call('GET', '/admin/suspended', undefined, boss.token)).body.users.map((x: { user: { snapname: string } }) => x.user.snapname);
  assert.deepEqual(suspended, [bad.snapname]);
});

test('posts of a suspended person are hidden until they are back, and child safety comes first', async () => {
  const [a, b, boss] = [await register('Sus'), await register('View'), await makeAdmin()];
  const [id, other] = [await write(a, 'Hello'), await write(a, 'Hello again')];
  await report(b, 'post', other);
  await report(a, 'post', other);
  await report(b, 'post', id, 'Harms a child');
  const [first] = (await call('GET', '/admin/reports', undefined, boss.token)).body.reports;
  assert.deepEqual([first.id, first.urgent], [id, true]);
  const see = async () => (await call('GET', `/posts/${id}`, undefined, b.token)).status;
  db.prepare("UPDATE users SET suspended_until = datetime('now', '+1 day') WHERE snapname = ?").run(a.snapname);
  assert.equal(await see(), 404);
  db.prepare('UPDATE users SET suspended_until = NULL WHERE snapname = ?').run(a.snapname);
  assert.equal(await see(), 200);
});

test('a reported photo is kept for the team only, also after it was taken back', async () => {
  const uploadDir = mkdtempSync(join(tmpdir(), 'ys-'));
  writeFileSync(join(uploadDir, 'ugly.jpg'), 'picture');
  const own = openDb(':memory:');
  for (const [id, name] of [[1, 'ann'], [2, 'ben']] as const)
    own.prepare("INSERT INTO users (id, first_name, last_name, email, mobile, snapname, password_hash, dob, verified) VALUES (?, ?, 'X', ?, ?, ?, 'x', '2000-01-01', 1)").run(id, name, `${name}@x.in`, `+9198765000${id}0`, name);
  own.exec("INSERT INTO conversations (id, pair_key) VALUES (1, '1:2'); INSERT INTO conversation_members (conversation_id, user_id) VALUES (1, 1), (1, 2)");
  own.exec("INSERT INTO messages (id, conversation_id, sender_id, kind, body, media_url) VALUES (1, 1, 1, 'photo', '', '/uploads/ugly.jpg')");
  const { takeEvidence } = await import('../src/evidence.ts');
  assert.deepEqual(takeEvidence(own, uploadDir, 'message', 1)?.evidence.files, ['/evidence/ugly.jpg']);
  own.exec("UPDATE messages SET kind = 'unsent', media_url = NULL WHERE id = 1; UPDATE old_files SET due = datetime('now', '-1 day')");
  await removeOldFiles(own, uploadDir);
  assert.equal(existsSync(join(uploadDir, 'ugly.jpg')), false);
  assert.equal(readFileSync(join(`${uploadDir}-evidence`, 'ugly.jpg'), 'utf8'), 'picture');
  const server = createApp(own, { uploadDir, signMedia: true, sendOtp: () => {} }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const links = mediaLinks(own);
  const query = links.sign('/uploads/ugly.jpg').split('?')[1]; // a link the people in the chat had
  assert.equal((await fetch(`${base}/evidence/ugly.jpg`)).status, 403);
  assert.equal((await fetch(`${base}/evidence/ugly.jpg?${query}`)).status, 403);
  assert.equal((await fetch(base + links.sign('/evidence/ugly.jpg'))).status, 200);
  server.close();
});

test('lists of people don’t show teens to adults who have nothing to do with them', async () => {
  const [star, teen, adult] = [await register('Star'), await register('Tara', yearsAgo(15)), await register('Gro')];
  await call('POST', `/users/${star.snapname}/follow`, {}, teen.token);
  const post = await write(star, 'Hi all');
  await call('POST', `/posts/${post}/react`, { value: 1 }, teen.token);
  const names = async (path: string, u: User) => (await call('GET', path, undefined, u.token)).body.users.map((x: { snapname: string }) => x.snapname);
  for (const path of [`/users/${star.snapname}/followers`, `/posts/${post}/likes`])
    assert.deepEqual([await names(path, adult), await names(path, star), await names(path, teen)], [[], [teen.snapname], [teen.snapname]], path);
});

test('half-made small photos are cleaned up', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-'));
  mkdirSync(`${dir}-small`);
  const [old, busy] = ['400-a.jpg.webp.part', '400-b.jpg.webp.part'].map((name) => join(`${dir}-small`, name));
  for (const file of [old, busy]) writeFileSync(file, 'x');
  utimesSync(old, 1, 1);
  await cleanSmallPhotos(dir);
  assert.deepEqual([existsSync(old), existsSync(busy)], [false, true]);
});
