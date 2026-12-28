import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fireReminders, nextYearly } from '../src/routes/reminders.ts';
import { call, db, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const meeting = (extra: object = {}) => {
  const eventAt = Date.now() + 2 * DAY;
  return { kind: 'meeting', title: 'Project work', withWhom: 'Study group', location: 'Canteen', eventAt, remindAt: eventAt - HOUR, ...extra };
};
const add = (u: User, body: object) => call('POST', '/reminders', body, u.token);
const list = async (u: User) => (await call('GET', '/reminders', undefined, u.token)).body;
const notes = async (u: User) =>
  (await call('GET', '/notifications', undefined, u.token)).body.notifications.map((n: { type: string; detail: string }) => [n.type, n.detail]);
const idOf = (u: User) => (db.prepare('SELECT id FROM users WHERE snapname = ?').get(u.snapname) as { id: number }).id;

test('yearly dates move to their next return', () => {
  const at = (s: string) => Date.parse(s);
  assert.equal(nextYearly(at('2008-05-04T04:30:00Z'), at('2026-12-28T00:00:00Z')), at('2027-05-04T04:30:00Z'));
  assert.equal(nextYearly(at('2024-02-29T00:00:00Z'), at('2025-01-01T00:00:00Z')), at('2025-03-01T00:00:00Z'));
  assert.equal(nextYearly(at('2024-02-29T00:00:00Z'), at('2027-06-01T00:00:00Z')), at('2028-02-29T00:00:00Z'));
  assert.equal(nextYearly(at('2030-01-01T00:00:00Z'), at('2026-01-01T00:00:00Z')), at('2030-01-01T00:00:00Z'));
});

test('a meeting reminds its owner and the people tagged, once', async () => {
  const [a, b, c] = [await register('Asha'), await register('Bina'), await register('Chitra')];
  assert.equal((await add(a, meeting({ location: '' }))).status, 400);
  assert.equal((await add(a, meeting({ remindAt: Date.now() - 1000 }))).status, 400);
  assert.equal((await add(a, meeting({ remindAt: Date.now() + 9 * DAY }))).status, 400);
  const made = await add(a, meeting({ people: [b.snapname] }));
  assert.equal(made.status, 201);
  const { id, remindAt } = made.body.reminder;
  assert.deepEqual(await notes(b), [['meeting', 'Project work']]);
  assert.deepEqual([(await list(b)).upcoming[0].isOwner, (await list(c)).upcoming.length], [false, 0]);

  for (const u of [a, b]) for (const now of [remindAt - 1, remindAt, remindAt + 1]) fireReminders(db, idOf(u), now);
  assert.deepEqual(await notes(a), [['reminder', 'Project work']]);
  assert.deepEqual(await notes(b), [['reminder', 'Project work'], ['meeting', 'Project work']]);

  const url = `/reminders/${id}`;
  assert.equal((await call('GET', url, undefined, c.token)).status, 404);
  assert.equal((await call('PUT', url, meeting(), b.token)).status, 403);
  assert.equal((await call('DELETE', url, undefined, b.token)).status, 204); // leaves
  assert.equal((await list(a)).upcoming[0].people.length, 0);
  assert.equal((await call('PUT', url, meeting({ title: 'Moved' }), a.token)).body.reminder.title, 'Moved');
  assert.equal((await call('DELETE', url, undefined, a.token)).status, 204);
  assert.deepEqual([(await list(a)).upcoming, await notes(a)], [[], []]);
});

test('tagging people in a meeting follows blocks and teen safety', async () => {
  const [a, b, teen] = [await register('Asha'), await register('Bina'), await register('Teen', yearsAgo(15))];
  assert.equal((await add(a, meeting({ people: [teen.snapname] }))).status, 400);
  assert.equal((await list(a)).upcoming.length, 0);
  await add(a, meeting({ people: [b.snapname] }));
  await call('POST', `/users/${a.snapname}/block`, {}, b.token);
  assert.equal((await list(b)).upcoming.length, 0);
  assert.equal((await add(a, meeting({ people: [b.snapname] }))).status, 400);
});

test('a life event comes back every year', async () => {
  const a = await register('Asha');
  const born = Date.now() - 6000 * DAY;
  const made = await add(a, { kind: 'life_event', title: 'Aai', category: 'Birthday', eventAt: born, remindAt: born - DAY });
  assert.equal(made.status, 201);
  const { eventAt, remindAt, yearly } = made.body.reminder;
  assert.equal(yearly, true);
  assert.equal(eventAt > Date.now() && remindAt > Date.now() && eventAt - remindAt <= 2 * DAY, true);
  fireReminders(db, idOf(a), remindAt);
  assert.deepEqual(await notes(a), [['reminder', 'Aai']]);
  fireReminders(db, idOf(a), remindAt + 100 * DAY);
  assert.equal((await notes(a)).length, 1);
  fireReminders(db, idOf(a), remindAt + 367 * DAY);
  assert.equal((await notes(a)).length, 2);
});
