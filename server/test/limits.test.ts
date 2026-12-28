import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Limiter } from '../src/limits.ts';
import { call, register } from './helpers.ts';

const login = (identifier: string, password: string) => call('POST', '/auth/login', { identifier, password });

test('a limiter resets after its window', () => {
  let now = 0;
  const l = new Limiter(2, 1000, () => now);
  l.use('a');
  l.use('a');
  assert.throws(() => l.use('a'), /Too many tries/);
  l.use('b');
  now = 1000;
  l.use('a');
});

test('guessing a password stops after 10 tries, whichever name is used, and only for that account', async () => {
  const [a, b] = [await register('Target'), await register('Bystander')];
  const email = `${a.snapname}@example.com`;
  for (let i = 0; i < 10; i++) assert.equal((await login(i % 2 ? email : a.snapname, 'wrongpass1')).status, 401);
  assert.equal((await login(a.snapname, 'secret123')).status, 429);
  assert.equal((await login(email, 'secret123')).status, 429);
  assert.equal((await login(b.snapname, 'secret123')).status, 200);
});

test('a correct login forgives earlier typos', async () => {
  const a = await register('Typo');
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 9; i++) assert.equal((await login(a.snapname, 'wrongpass1')).status, 401);
    assert.equal((await login(a.snapname, 'secret123')).status, 200);
  }
});

test('reset codes: sending stops after 5 without revealing the account, and guesses add up across codes', async () => {
  const a = await register('Reset');
  const forgot = () => call('POST', '/auth/forgot', { identifier: a.snapname });
  const guess = (code: string) => call('POST', '/auth/reset', { identifier: a.snapname, code, newPassword: 'newpass123' });
  let code = '';
  let wrong = 0;
  // Signing up already sent one code, so 4 are left.
  for (let round = 0; round < 4; round++) {
    code = (await forgot()).body.devCode;
    assert.ok(code);
    const bad = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4 && wrong < 15; i++, wrong++) assert.equal((await guess(bad)).status, 400);
  }
  assert.equal(wrong, 15);
  assert.equal((await guess(code)).status, 429);
  const refused = await forgot();
  assert.deepEqual([refused.status, refused.body], [200, { sent: true }]);
});
