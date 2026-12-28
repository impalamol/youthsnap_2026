import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { openDb } from '../src/db.ts';
import { base, call, db, register, yearsAgo } from './helpers.ts';

const video = { kind: 'video', mediaUrl: '/uploads/v.mp4', durationMs: 20_000 };
const newChallenge = (token: string, extra = {}) =>
  call('POST', '/challenges', { title: 'Dhol step', hashtags: '#DholStep नाच', type: 'video', ...extra }, token);

describe('challenges', () => {
  test('enter once with the right kind of post; most liked entry wins', async () => {
    const [host, a, b] = [await register('Host'), await register('Aa'), await register('Bb')];
    const { body, status } = await newChallenge(host.token);
    assert.equal(status, 201);
    const id = body.challenge.id;
    assert.deepEqual(body.challenge.hashtags, ['dholstep', 'नाच']);

    assert.equal((await call('POST', '/posts', { ...video, challengeId: id }, host.token)).status, 400, 'not your own');
    assert.equal((await call('POST', '/posts', { kind: 'text', body: 'hi', challengeId: id }, a.token)).status, 400, 'wrong kind');
    const first = await call('POST', '/posts', { ...video, challengeId: id }, a.token);
    assert.deepEqual(first.body.post.challenge, { id, title: 'Dhol step' });
    assert.equal((await call('POST', '/posts', { ...video, challengeId: id }, a.token)).status, 400, 'only once');
    const second = await call('POST', '/posts', { ...video, challengeId: id }, b.token);
    await call('POST', `/posts/${second.body.post.id}/react`, { value: 1 }, host.token);

    // Entries carry the challenge hashtags.
    assert.equal((await call('GET', '/posts/hashtag/dholstep', undefined, host.token)).body.postCount, 2);

    assert.equal((await call('GET', `/challenges/${id}`, undefined, a.token)).body.winnerPostId, null);
    assert.equal((await call('POST', `/challenges/${id}/end`, {}, a.token)).status, 403);
    await call('POST', `/challenges/${id}/end`, {}, host.token);
    const ended = (await call('GET', `/challenges/${id}`, undefined, a.token)).body;
    assert.equal(ended.winnerPostId, second.body.post.id);
    assert.deepEqual(ended.entries.map((e: { id: number }) => e.id), [second.body.post.id, first.body.post.id]);

    const late = await register('Late');
    assert.match((await call('POST', '/posts', { ...video, challengeId: id }, late.token)).body.error, /ended/);

    // Deleting the challenge keeps the entries as normal posts.
    assert.equal((await call('DELETE', `/challenges/${id}`, undefined, host.token)).status, 204);
    assert.equal((await call('GET', `/posts/${first.body.post.id}`, undefined, a.token)).body.post.challenge, null);
  });

  test('selected and followers-only challenges stay private, including on entries', async () => {
    const [host, friend, stranger] = [await register('Host'), await register('Friend'), await register('Stranger')];
    const { body } = await newChallenge(host.token, { audience: 'selected', invite: [friend.snapname] });
    const id = body.challenge.id;
    const inbox = (await call('GET', '/notifications', undefined, friend.token)).body.notifications;
    assert.equal(inbox[0].type, 'challenge');
    assert.equal(inbox[0].entityId, id);
    assert.equal((await call('GET', '/challenges?scope=invited', undefined, friend.token)).body.challenges.length, 1);
    assert.equal((await call('GET', `/challenges/${id}`, undefined, stranger.token)).status, 404);
    const entry = (await call('POST', '/posts', { ...video, challengeId: id }, friend.token)).body.post;
    assert.equal((await call('GET', `/posts/${entry.id}`, undefined, stranger.token)).body.post.challenge, null);

    const followers = (await newChallenge(host.token, { audience: 'followers' })).body.challenge.id;
    assert.equal((await call('GET', `/challenges/${followers}`, undefined, stranger.token)).status, 404);
    await call('POST', `/users/${host.snapname}/follow`, {}, stranger.token);
    assert.equal((await call('GET', `/challenges/${followers}`, undefined, stranger.token)).status, 200);
  });

  test('age groups are enforced and strangers cannot challenge a teen', async () => {
    const [adult, teen] = [await register('Adult', yearsAgo(22)), await register('Teen', yearsAgo(15))];
    const id = (await newChallenge(adult.token, { ageGroup: '18-25' })).body.challenge.id;
    assert.equal((await call('GET', `/challenges/${id}`, undefined, teen.token)).status, 404);
    assert.equal((await call('POST', '/posts', { ...video, challengeId: id }, teen.token)).status, 404);

    const invite = { audience: 'selected', invite: [teen.snapname] };
    assert.equal((await newChallenge(adult.token, invite)).status, 400);
    await call('POST', `/users/${adult.snapname}/follow`, {}, teen.token);
    assert.equal((await newChallenge(adult.token, invite)).status, 201);
  });

  test('blocked users cannot see it; only admins post official challenges', async () => {
    const [host, blocked] = [await register('Host'), await register('Blocked')];
    const id = (await newChallenge(host.token)).body.challenge.id;
    await call('POST', `/users/${blocked.snapname}/block`, {}, host.token);
    assert.equal((await call('GET', `/challenges/${id}`, undefined, blocked.token)).status, 404);

    assert.equal((await newChallenge(host.token, { official: true })).status, 403);
    db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(host.snapname);
    assert.equal((await newChallenge(host.token, { official: true })).body.challenge.isOfficial, true);
  });
});

describe('TwoMinuteStory and uploads', () => {
  test('two minutes allowed only for TwoMinuteStory, listed apart from reels', async () => {
    const a = await register('Story');
    const long = { ...video, durationMs: 110_000 };
    assert.equal((await call('POST', '/posts', long, a.token)).status, 400);
    const post = (await call('POST', '/posts', { ...long, format: 'two_minute' }, a.token)).body.post;
    assert.equal(post.format, 'two_minute');
    assert.equal((await call('POST', '/posts', { ...long, durationMs: 125_000, format: 'two_minute' }, a.token)).status, 400);
    const ids = async (q: string) => (await call('GET', `/posts/reels${q}`, undefined, a.token)).body.posts.map((p: { id: number }) => p.id);
    assert.ok(!(await ids('')).includes(post.id));
    assert.ok((await ids('?format=two_minute')).includes(post.id));
  });

  test('refuses outside media, unsafe links and non-media files', async () => {
    const a = await register('Media');
    assert.equal((await call('POST', '/posts', { kind: 'photo', mediaUrl: 'https://evil.example/track.png' }, a.token)).status, 400);
    assert.equal((await call('POST', '/posts', { kind: 'link', linkUrl: 'javascript:alert(1)' }, a.token)).status, 400);
    assert.equal((await call('POST', '/posts', { kind: 'link', linkUrl: 'https://example.com' }, a.token)).status, 201);

    const upload = (type: string) => {
      const form = new FormData();
      form.append('file', new Blob(['x'], { type }), 'x');
      return fetch(`${base}/uploads`, { method: 'POST', body: form, headers: { authorization: `Bearer ${a.token}` } });
    };
    assert.equal((await upload('text/html')).status, 400);
    const ok = await upload('video/3gpp');
    assert.equal(ok.status, 201);
    assert.match(((await ok.json()) as { url: string }).url, /^\/uploads\/[a-f0-9]+\.3gp$/);
  });

  test('follower lists', async () => {
    const [a, b] = [await register('Lista'), await register('Listb')];
    await call('POST', `/users/${b.snapname}/follow`, {}, a.token);
    const names = async (path: string) => (await call('GET', path, undefined, a.token)).body.users.map((u: { snapname: string }) => u.snapname);
    assert.deepEqual(await names(`/users/${b.snapname}/followers`), [a.snapname]);
    assert.deepEqual(await names(`/users/${a.snapname}/following`), [b.snapname]);
  });
});

test('an older database is upgraded without losing data', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ys-')), 'old.db');
  openDb(file).close();
  const old = new DatabaseSync(file);
  // The triggers are newer than `reports` was.
  for (const { name } of old.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'reported_%'").all() as { name: string }[]) old.exec(`DROP TRIGGER ${name}`);
  old.exec(`DROP TABLE reports;
    CREATE TABLE reports (id INTEGER PRIMARY KEY, reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('user', 'post', 'comment', 'discussion')), target_id INTEGER NOT NULL,
      reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    DROP INDEX posts_challenge; ALTER TABLE posts DROP COLUMN challenge_id; ALTER TABLE posts DROP COLUMN format;
    ALTER TABLE users DROP COLUMN is_admin;
    INSERT INTO users (id, first_name, last_name, email, mobile, snapname, password_hash, dob) VALUES (1, 'A', 'B', 'a@b.c', '1', 'ab', 'x', '2000-01-01');
    INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES (1, 'post', 5, 'spam');`);
  old.close();
  const upgraded = openDb(file);
  assert.equal((upgraded.prepare('SELECT reason FROM reports').get() as { reason: string }).reason, 'spam');
  upgraded.prepare("INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES (1, 'challenge', 1, 'bad')").run();
  upgraded.prepare('SELECT format, challenge_id FROM posts').all();
  upgraded.close();
});
