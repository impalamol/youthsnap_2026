import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const chat = async (a: User, b: User) => (await call('POST', `/messages/with/${b.snapname}`, {}, a.token)).body.conversation.id as number;
const send = (id: number, u: User, body: object) => call('POST', `/messages/${id}`, body, u.token);

test('voice messages: length, preview, and only real recordings', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const id = await chat(a, b);
  const sent = await send(id, a, { mediaUrl: '/uploads/v1.m4a', voiceMs: 4200 });
  assert.equal(sent.status, 201);
  const [m] = (await call('GET', `/messages/${id}`, undefined, b.token)).body.messages;
  assert.deepEqual([m.kind, m.mediaUrl, m.durationMs, m.isMine], ['voice', '/uploads/v1.m4a', 4200, false]);
  assert.equal((await call('GET', '/messages', undefined, b.token)).body.conversations[0].lastMessage.body, '🎤 Voice message');

  assert.equal((await send(id, a, { mediaUrl: '/uploads/v1.m4a', voiceMs: 200_000 })).status, 400); // too long
  assert.equal((await send(id, a, { mediaUrl: '/uploads/p.jpg', voiceMs: 4200 })).status, 400); // a photo
  assert.equal((await send(id, a, { mediaUrl: '/uploads/v1.m4a' })).status, 400); // no length
  assert.equal((await send(id, a, { voiceMs: 4200 })).status, 400); // no recording
  assert.equal((await send(id, a, { mediaUrl: '/uploads/p.jpg' })).body.message.kind, 'photo');
});

test('voice messages can’t go between a teen and an adult', async () => {
  const [teen, adult] = [await register('Teen'), await register('Adult')];
  db.prepare("UPDATE users SET dob = date('now', '-15 years') WHERE snapname = ?").run(teen.snapname);
  await call('POST', `/users/${adult.snapname}/follow`, {}, teen.token);
  const id = await chat(teen, adult);
  assert.equal((await send(id, adult, { mediaUrl: '/uploads/v1.m4a', voiceMs: 900 })).status, 403);
  assert.equal((await send(id, teen, { mediaUrl: '/uploads/v1.m4a', voiceMs: 900 })).status, 403);
  assert.equal((await send(id, adult, { body: 'hi' })).status, 201);
});
