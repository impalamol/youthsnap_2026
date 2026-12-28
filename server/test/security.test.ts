import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register } from './helpers.ts';

test('changing the password needs the current one and signs out other phones', async () => {
  const a = await register('Asha');
  const login = (password: string) => call('POST', '/auth/login', { identifier: a.snapname, password });
  const start = 'monsoon-trek-77';
  // The test helper's password is not known here, so it is set through a reset code first.
  const { devCode } = (await call('POST', '/auth/forgot', { identifier: a.snapname })).body;
  assert.equal((await call('POST', '/auth/reset', { identifier: a.snapname, code: devCode, newPassword: start })).status, 200);
  const [here, other] = [(await login(start)).body.token, (await login(start)).body.token];
  const change = (current: string, newPassword: string) => call('POST', '/auth/change-password', { current, newPassword }, here);

  assert.equal((await change('wrong', 'river-stone-42')).status, 400);
  assert.equal((await change(start, start)).status, 400);
  for (const easy of ['password123', 'Qwerty@12345', 'india2026!', 'short1']) assert.equal((await change(start, easy)).status, 400, easy);
  assert.equal((await call('GET', '/users/me', undefined, other)).status, 200);
  assert.equal((await change(start, 'river-stone-42')).status, 200);
  assert.equal((await call('GET', '/users/me', undefined, here)).status, 200);
  assert.equal((await call('GET', '/users/me', undefined, other)).status, 401);
  assert.equal((await login(start)).status, 401);
  assert.equal((await login('river-stone-42')).status, 200);
  assert.equal((await call('POST', '/auth/change-password', { current: 'x', newPassword: 'river-stone-43' })).status, 401);
});

test('a password reset does not tell whether an account exists', async () => {
  const a = await register('Bina');
  const reset = async (identifier: string) => {
    const { status, body } = await call('POST', '/auth/reset', { identifier, code: '000000', newPassword: 'river-stone-42' });
    return [status, body.error];
  };
  assert.deepEqual(await reset(a.snapname), await reset('nobody.at.all'));
  let last: unknown[][] = [];
  for (let i = 0; i < 16; i++) last = [await reset(a.snapname), await reset('nobody.at.all')];
  assert.equal(last[0][0], 429);
  assert.deepEqual(last[0], last[1]);
});

const person = (email: string, mobile: string, snapname: string) => ({
  firstName: 'Mira', lastName: 'Rao', email, mobile, snapname, password: 'secret123', dob: '2000-01-01', acceptTerms: true,
});

test('one mobile number is one account, however it is written', async () => {
  const first = await call('POST', '/auth/signup', person('m1@example.com', '+91 98123 45678', 'mira.one'));
  assert.equal(first.status, 201, JSON.stringify(first.body));
  await call('POST', '/auth/verify', { userId: first.body.userId, code: first.body.devCode });
  for (const same of ['9812345678', '09812345678', '919812345678', '+91-98123-45678']) {
    assert.equal((await call('POST', '/auth/signup', person('m2@example.com', same, 'mira.two'))).status, 409, same);
    assert.equal((await call('POST', '/auth/login', { identifier: same, password: 'secret123' })).status, 200, same);
  }
  for (const wrong of ['1234567890', '+91 12345 67890', '98123', '+0123456789', '12025550123']) {
    assert.equal((await call('POST', '/auth/signup', person('m2@example.com', wrong, 'mira.two'))).status, 400, wrong);
  }
  assert.equal((await call('POST', '/auth/signup', person('m2@example.com', '+1 202 555 0123', 'mira.two'))).status, 201);
});

test('an unfinished sign-up keeps an email and number for an hour, a finished one for good', async () => {
  const stranger = await call('POST', '/auth/signup', { ...person('real@example.com', '9812300001', 'real.name'), password: 'stranger1' });
  const owner = person('real@example.com', '9812300001', 'real.name');
  assert.equal((await call('POST', '/auth/signup', owner)).status, 409);
  const later = () => db.prepare("UPDATE users SET created_at = datetime('now', '-2 hours') WHERE email = 'real@example.com'").run();
  later();
  const mine = await call('POST', '/auth/signup', owner);
  assert.equal(mine.status, 201);
  // The stranger's code belongs to the sign-up that is gone.
  assert.notEqual((await call('POST', '/auth/verify', { userId: stranger.body.userId, code: stranger.body.devCode })).status, 200);
  assert.equal((await call('POST', '/auth/verify', { userId: mine.body.userId, code: mine.body.devCode })).status, 200);
  later();
  assert.equal((await call('POST', '/auth/signup', owner)).status, 409);
});
