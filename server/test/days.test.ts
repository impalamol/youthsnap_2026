import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register, yearsAgo } from './helpers.ts';

const today = new Date().toISOString().slice(0, 10);
const wish = { day: today.slice(5), emoji: '🎉', title: 'Youth Day', message: 'Enjoy!' };

test('Valentine Week is there from the start; only admins manage days', async () => {
  const [user, admin] = [await register('Asha'), await register('Admin')];
  db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(admin.snapname);
  assert.equal((await call('GET', '/days', undefined, user.token)).status, 404);
  assert.equal((await call('POST', '/days', wish, user.token)).status, 404);
  const { days } = (await call('GET', '/days', undefined, admin.token)).body;
  assert.deepEqual(days.map((d: { day: string }) => d.day), ['02-07', '02-08', '02-09', '02-10', '02-11', '02-12', '02-13', '02-14']);
  assert.equal((await call('POST', '/days', { ...wish, day: '02-30' }, admin.token)).status, 400);
  assert.equal((await call('POST', '/days', { ...wish, day: '02-14' }, admin.token)).status, 409);
  assert.equal((await call('PUT', '/days/9999', wish, admin.token)).status, 404);
  const changed = await call('PUT', `/days/${days[0].id}`, { ...days[0], message: 'New words', bannerUrl: '/uploads/rose.jpg' }, admin.token);
  assert.equal(changed.body.day.message, 'New words');
  assert.equal(changed.body.day.bannerUrl, '/uploads/rose.jpg');
  assert.equal((await call('DELETE', `/days/${days[1].id}`, undefined, admin.token)).status, 204);
});

test('a wish shows on its day, once, and adult ones never to teens', async () => {
  const [adult, teen, admin] = [await register('Omkar'), await register('Tara', yearsAgo(15)), await register('Admin')];
  db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(admin.snapname);
  const shown = async (u: { token: string }) => (await call('GET', `/days/today?date=${today}`, undefined, u.token)).body.day?.title ?? null;
  assert.equal(await shown(adult), null);
  const { day } = (await call('POST', '/days', { ...wish, adultsOnly: true }, admin.token)).body;
  assert.equal(await shown(adult), 'Youth Day');
  assert.equal(await shown(teen), null);
  await call('PUT', `/days/${day.id}`, wish, admin.token);
  assert.equal(await shown(teen), 'Youth Day');
  await call('POST', '/days/seen', { date: today }, adult.token);
  assert.equal(await shown(adult), null);
  await call('PUT', `/days/${day.id}`, { ...wish, active: false }, admin.token);
  assert.equal(await shown(teen), null);
  assert.equal((await call('GET', '/days/today?date=2020-02-14', undefined, teen.token)).status, 400);
});
