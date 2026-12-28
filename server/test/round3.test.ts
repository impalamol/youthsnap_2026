import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { noteUpload, removeOldFiles } from '../src/old-files.ts';
import { fireReminders } from '../src/routes/reminders.ts';
import { call, db, register, yearsAgo, settle } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const follow = (a: User, b: User) => call('POST', `/users/${b.snapname}/follow`, {}, a.token);

test('files are deleted when nothing uses them any more, and only then', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-'));
  const files = ['shared', 'alone', 'face', 'cover', 'chat', 'draft', 'fresh'].map((name) => `${name}.jpg`);
  for (const name of files) writeFileSync(join(dir, name), 'x');
  const left = () => files.filter((name) => existsSync(join(dir, name))).map((name) => name.slice(0, -4));
  const clean = async () => {
    db.exec("UPDATE old_files SET due = datetime(due, '-1 hour')");
    await removeOldFiles(db, dir);
  };
  const [a, b] = [await register('Ama'), await register('Bina')];
  const photo = async (u: User, ...names: string[]) =>
    (await call('POST', '/posts', { kind: 'photo', photos: names.map((n) => ({ url: `/uploads/${n}.jpg`, aspect: 1 })) }, u.token)).body.post.id as number;
  const mine = await photo(a, 'shared', 'alone');
  await photo(b, 'shared');
  await call('PATCH', '/users/me', { avatarUrl: '/uploads/face.jpg', coverUrls: ['/uploads/cover.jpg'] }, a.token);
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id as number;
  const sent = await call('POST', `/messages/${chat}`, { mediaUrl: '/uploads/chat.jpg' }, a.token);
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  noteUpload(db, '/uploads/draft.jpg', (db.prepare('SELECT id FROM users WHERE snapname = ?').get(a.snapname) as { id: number }).id);
  await clean();
  assert.equal(left().length, 7);

  await call('DELETE', `/posts/${mine}`, undefined, a.token);
  await clean();
  assert.deepEqual(left(), ['shared', 'face', 'cover', 'chat', 'draft', 'fresh']);
  await call('PATCH', '/users/me', { coverUrls: [] }, a.token);
  const message = db.prepare("SELECT id FROM messages WHERE media_url = '/uploads/chat.jpg'").get() as { id: number };
  await call('DELETE', `/messages/${chat}/${message.id}`, undefined, a.token);
  await clean();
  assert.deepEqual(left(), ['shared', 'face', 'draft', 'fresh']);
  // An upload that was never used goes after three days; a file nobody noted is left alone.
  db.exec("UPDATE old_files SET due = datetime(due, '-3 days')");
  await clean();
  assert.deepEqual(left(), ['shared', 'face', 'fresh']);
});

test('one rule for every way to reach a teen privately', async () => {
  const [teen, adult] = [await register('Tia', yearsAgo(15)), await register('Adit')];
  await call('PATCH', '/users/me', { isPrivate: false, bio: 'Class 9, Pune' }, teen.token);
  await follow(adult, teen);
  const story = (await call('POST', '/stories', { mediaUrl: '/uploads/s.jpg', mediaType: 'image' }, teen.token)).body.story.id as number;
  const post = (await call('POST', '/posts', { kind: 'text', body: 'hello' }, teen.token)).body.post.id as number;
  const reply = () => call('POST', `/stories/${story}/comments`, { body: 'hi' }, adult.token);
  const comment = (isPrivate: boolean) => call('POST', `/posts/${post}/comments`, { body: 'hi', isPrivate }, adult.token);
  const shown = async () => (await call('GET', `/stories/user/${teen.snapname}`, undefined, adult.token)).body.stories[0].allowComments;
  assert.deepEqual([(await reply()).status, (await comment(true)).status, (await comment(false)).status, await shown()], [403, 403, 201, false]);
  await follow(teen, adult);
  assert.deepEqual([(await reply()).status, (await comment(true)).status, await shown()], [201, 201, true]);

  // A private teen's bio looks empty to strangers.
  await call('PATCH', '/users/me', { isPrivate: true }, teen.token);
  const stranger = await register('Som');
  const bio = async (u: User) => (await call('GET', `/users/${teen.snapname}`, undefined, u.token)).body.user.bio;
  assert.deepEqual([await bio(stranger), await bio(adult)], ['', 'Class 9, Pune']);

  // Reported private words go with the report; only the person who got them can report them.
  const { id } = db.prepare('SELECT id FROM story_comments WHERE story_id = ?').get(story) as { id: number };
  const report = (u: User) => call('POST', '/reports', { targetType: 'story_reply', targetId: id, reason: 'Unkind words' }, u.token);
  assert.deepEqual([(await report(stranger)).status, (await report(teen)).status], [404, 201]);
  assert.equal(JSON.parse((db.prepare("SELECT evidence FROM reports WHERE target_type = 'story_reply'").get() as { evidence: string }).evidence).text, 'hi');
});

test('a reported message can be read and removed by the team', async () => {
  const [a, b, admin] = [await register('Mira'), await register('Nico'), await register('Omi')];
  db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(admin.snapname);
  const chat = (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id as number;
  await call('POST', `/messages/${chat}`, { body: 'ugly words' }, a.token);
  const { id } = db.prepare("SELECT id FROM messages WHERE body = 'ugly words'").get() as { id: number };
  const report = (u: User) => call('POST', '/reports', { targetType: 'message', targetId: id, reason: 'Reported message' }, u.token);
  assert.deepEqual([(await report(a)).status, (await report(admin)).status, (await report(b)).status], [404, 404, 201]);
  const open = (await call('GET', '/admin/reports', undefined, admin.token)).body.reports.find((x: { type: string }) => x.type === 'message');
  assert.deepEqual([open.evidence[0].text, open.author.snapname], ['ugly words', a.snapname]);
  assert.equal((await settle(admin.token, { type: 'message', id, action: 'remove' })).status, 200);
  assert.deepEqual({ ...(db.prepare('SELECT kind, body FROM messages WHERE id = ?').get(id) as object) }, { kind: 'unsent', body: '' });
});

test('permission for tags and meetings is checked again after things change', async () => {
  const [host, guest, other] = [await register('Hari'), await register('Gita'), await register('Ravi')];
  const post = (await call('POST', '/posts', { kind: 'text', body: 'us', tags: [{ snapname: guest.snapname, isPrivate: true }] }, host.token)).body.post.id as number;
  await call('PATCH', '/users/me', { tagPermission: 'nobody' }, guest.token);
  const tag = (isPrivate: boolean) => call('PUT', `/posts/${post}/tags`, { tags: [{ snapname: guest.snapname, isPrivate }] }, host.token);
  assert.deepEqual([(await tag(true)).status, (await tag(false)).status], [200, 400]);

  const at = Date.now() + 60_000;
  const meeting = { kind: 'meeting', title: 'Match', withWhom: 'Team', location: 'Ground', eventAt: at, remindAt: at, people: [guest.snapname, other.snapname] };
  const made = await call('POST', '/reminders', meeting, host.token);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const people = async (u: User) =>
    ((await call('GET', `/reminders/${made.body.reminder.id}`, undefined, u.token)).body.reminder?.people as { snapname: string }[] | undefined)?.map((x) => x.snapname).sort();
  assert.deepEqual(await people(other), [guest.snapname, other.snapname]);
  await call('POST', `/users/${guest.snapname}/block`, {}, other.token);
  assert.deepEqual([await people(other), (await people(host))?.length], [[other.snapname], 2]);
  await call('POST', `/users/${host.snapname}/block`, {}, guest.token);
  const { id } = db.prepare('SELECT id FROM users WHERE snapname = ?').get(guest.snapname) as { id: number };
  fireReminders(db, id, at + 1);
  assert.equal(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'reminder'").get(id), undefined);
  assert.deepEqual(await people(host), [other.snapname]);
});
