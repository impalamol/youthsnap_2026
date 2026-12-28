import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addEntry, split } from '../src/wallet.ts';
import { call, db, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const idOf = (u: User) => (db.prepare('SELECT id FROM users WHERE snapname = ?').get(u.snapname) as { id: number }).id;
const wallet = async (u: User) => (await call('GET', '/wallet', undefined, u.token)).body;
const UPI = { method: 'upi', upi: 'asha.p@okbank' };
const BANK = { method: 'bank', name: 'Asha Patil', account: '123456789012', ifsc: 'sbin0001234' };
const askCode = (u: User, amount: number, more = {}) => call('POST', '/wallet/withdraw/code', { amount, to: UPI, password: 'secret123', via: 'mobile', ...more }, u.token);
const confirm = (u: User, code: string) => call('POST', '/wallet/withdraw', { code }, u.token);
const withdraw = async (u: User, amount: number, more = {}) => {
  const asked = await askCode(u, amount, more);
  return asked.status === 200 ? confirm(u, asked.body.devCode) : asked;
};
const admin = async () => {
  const u = await register('Boss');
  db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(u.snapname);
  return u;
};
const told = async (u: User) => (await call('GET', '/notifications', undefined, u.token)).body.notifications.map((n: { type: string }) => n.type);

test('2% fee and 18% GST on the fee, to the paisa', () => {
  assert.deepEqual(split(1000_00), { amount: 1000_00, fee: 20_00, gst: 3_60, payout: 976_40 });
  for (let amount = 100_00; amount < 300_00; amount += 37) {
    const s = split(amount);
    assert.equal(s.fee + s.gst + s.payout, amount);
    assert.ok([s.fee, s.gst, s.payout].every(Number.isInteger));
  }
});

test('gifts and rewards make the balance, and each counts once', async () => {
  const [boss, asha, bina] = [await admin(), await register('Asha'), await register('Bina')];
  const gift = { userId: idOf(asha), kind: 'gift', amount: 250_50, fromId: idOf(bina), ref: 'payment:1' } as const;
  assert.deepEqual([addEntry(db, gift), addEntry(db, gift)], [true, false]);
  assert.throws(() => addEntry(db, { ...gift, amount: -5, ref: 'x' }));

  const reward = { snapname: asha.snapname, amount: 1000_00, note: 'Contest prize', key: 'reward-one' };
  assert.equal((await call('POST', '/admin/wallet/rewards', reward, bina.token)).status, 404);
  assert.equal((await call('POST', '/admin/wallet/rewards', { ...reward, snapname: boss.snapname }, boss.token)).status, 403);
  for (let i = 0; i < 2; i++) assert.equal((await call('POST', '/admin/wallet/rewards', reward, boss.token)).status, 201);

  const w = await wallet(asha);
  assert.deepEqual([w.balance, w.gifts, w.rewards], [1250_50, 250_50, 1000_00]);
  assert.deepEqual(w.people.map((p: User) => p.snapname), [bina.snapname]);
  assert.deepEqual([w.last.note, w.last.from], ['Contest prize', null]); // not which admin gave it
  assert.equal((await told(asha)).filter((x: string) => x === 'reward').length, 1);
  assert.equal((await wallet(bina)).balance, 0);
  assert.equal((await call('GET', '/wallet')).status, 401);
});

test('a withdrawal leaves the balance at once and is paid or returned one time', async () => {
  const [boss, asha] = [await admin(), await register('Asha')];
  addEntry(db, { userId: idOf(asha), kind: 'reward', amount: 1000_00, ref: 'start' });
  assert.equal((await withdraw(asha, 1000_01)).status, 400);
  assert.equal((await withdraw(asha, 99_99)).status, 400);
  assert.equal((await withdraw(asha, 100.5)).status, 400);
  assert.equal((await withdraw(asha, 500_00, { to: { method: 'upi', upi: 'not a upi id' } })).status, 400);
  assert.equal((await withdraw(asha, 500_00, { password: 'wrong' })).status, 400);
  assert.equal((await wallet(asha)).balance, 1000_00);

  // The same code twice at the same moment: only one goes through.
  const { devCode } = (await askCode(asha, 600_00)).body;
  assert.equal((await wallet(asha)).balance, 1000_00); // nothing leaves before the code
  const both = await Promise.all([confirm(asha, devCode), confirm(asha, devCode)]);
  assert.deepEqual(both.map((x) => x.status).sort(), [201, 400]);
  assert.equal((await askCode(asha, 100_00)).status, 409);
  let w = await wallet(asha);
  assert.deepEqual([w.balance, w.waiting.payout, w.waiting.to], [400_00, 585_84, 'as•••@okbank']);
  assert.equal((await call('POST', '/users/me/delete', { password: 'secret123' }, asha.token)).status, 409);

  assert.equal((await call('GET', '/admin/wallet/withdrawals', undefined, asha.token)).status, 404);
  const [open] = (await call('GET', '/admin/wallet/withdrawals', undefined, boss.token)).body.withdrawals;
  assert.deepEqual([open.payout, open.to.upi, open.author.snapname], [585_84, 'asha.p@okbank', asha.snapname]);
  const settle = (status: string) => call('POST', `/admin/wallet/withdrawals/${open.id}`, { status, note: 'UPI ID not found' }, boss.token);
  assert.deepEqual([(await settle('returned')).status, (await settle('returned')).status, (await settle('paid')).status], [200, 404, 404]);
  w = await wallet(asha);
  assert.deepEqual([w.balance, w.waiting, w.last.kind], [1000_00, null, 'returned']);

  assert.equal((await withdraw(asha, 1000_00, { to: BANK, via: 'email' })).status, 201);
  assert.equal((await wallet(asha)).waiting.to, 'account •••9012');
  const [again] = (await call('GET', '/admin/wallet/withdrawals', undefined, boss.token)).body.withdrawals;
  assert.deepEqual(again.to, { ...BANK, ifsc: 'SBIN0001234' });
  await call('POST', `/admin/wallet/withdrawals/${again.id}`, { status: 'paid', note: 'UTR 123456' }, boss.token);
  w = await wallet(asha);
  assert.deepEqual([w.balance, w.waiting], [0, null]);
  assert.deepEqual((await told(asha)).filter((x: string) => x.startsWith('withdrawal')), ['withdrawal_paid', 'withdrawal_started', 'withdrawal_returned', 'withdrawal_started']);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM withdrawals').all()).includes(BANK.account)); // not kept once settled

  // The books stay when the account goes.
  assert.equal((await call('POST', '/users/me/delete', { password: 'secret123' }, asha.token)).status, 204);
  assert.equal((db.prepare("SELECT status FROM withdrawals WHERE id = ?").get(again.id) as { status: string }).status, 'paid');
});

test('withdrawing starts at 18, and the password can’t be guessed', async () => {
  const [teen, asha] = [await register('Tara', yearsAgo(15)), await register('Asha')];
  for (const u of [teen, asha]) addEntry(db, { userId: idOf(u), kind: 'reward', amount: 500_00, ref: `s${u.snapname}` });
  assert.equal((await withdraw(teen, 200_00)).status, 403);
  assert.equal((await wallet(teen)).isAdult, false);
  for (let i = 0; i < 5; i++) assert.equal((await withdraw(asha, 200_00, { password: 'guess' })).status, 400);
  assert.equal((await withdraw(asha, 200_00)).status, 429);
});

test('the code counts for one amount and account, for a few tries and a few minutes', async () => {
  const asha = await register('Asha');
  addEntry(db, { userId: idOf(asha), kind: 'reward', amount: 1000_00, ref: 'code-test' });
  assert.equal((await confirm(asha, '000000')).status, 400);
  for (const to of [{ ...BANK, account: '12345' }, { ...BANK, ifsc: 'SBIN1001234' }, { method: 'cash' }]) assert.equal((await askCode(asha, 200_00, { to })).status, 400);

  const first = (await askCode(asha, 200_00, { via: 'email' })).body;
  assert.match(first.sentTo, /^as•••@example\.com$/);
  const second = (await askCode(asha, 300_00, { to: BANK })).body;
  if (first.devCode !== second.devCode) assert.equal((await confirm(asha, first.devCode)).status, 400);
  const wrong = second.devCode === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) assert.equal((await confirm(asha, wrong)).status, 400);
  assert.equal((await confirm(asha, second.devCode)).status, 400); // too many tries

  const third = (await askCode(asha, 200_00)).body;
  db.prepare('UPDATE withdrawal_requests SET expires_at = 1').run();
  assert.equal((await confirm(asha, third.devCode)).status, 400);
  assert.equal((await wallet(asha)).balance, 1000_00);
  assert.equal((await withdraw(asha, 200_00)).status, 201);
  assert.equal((await wallet(asha)).balance, 800_00);
});
