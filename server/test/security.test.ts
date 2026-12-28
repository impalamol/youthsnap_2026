import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, register } from './helpers.ts';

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
