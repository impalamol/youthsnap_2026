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
  assert.deepEqual([open.payout, open.to, open.masked, open.author.snapname], [585_84, null, 'as•••@okbank', asha.snapname]);
  assert.equal((await call('POST', `/admin/wallet/withdrawals/${open.id}`, { status: 'paid', note: 'UTR 1' }, boss.token)).status, 409); // not claimed
  assert.equal((await call('POST', `/admin/wallet/withdrawals/${open.id}/claim`, {}, boss.token)).status, 200);
  const settle = (status: string) => call('POST', `/admin/wallet/withdrawals/${open.id}`, { status, note: 'UPI ID not found' }, boss.token);
  assert.deepEqual([(await settle('returned')).status, (await settle('returned')).status, (await settle('paid')).status], [200, 404, 404]);
  w = await wallet(asha);
  assert.deepEqual([w.balance, w.waiting, w.last.kind], [1000_00, null, 'returned']);

  assert.equal((await withdraw(asha, 1000_00, { to: BANK, via: 'email' })).status, 201);
  assert.equal((await wallet(asha)).waiting.to, 'account •••9012');
  const [{ id: next }] = (await call('GET', '/admin/wallet/withdrawals', undefined, boss.token)).body.withdrawals;
  await call('POST', `/admin/wallet/withdrawals/${next}/claim`, {}, boss.token);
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
  const [teen, asha] = [await register('Tara'), await register('Asha')];
  for (const u of [teen, asha]) addEntry(db, { userId: idOf(u), kind: 'reward', amount: 500_00, ref: `s${u.snapname}` });
  // Money from before the rule that nobody under 18 earns.
  db.prepare('UPDATE users SET dob = ? WHERE id = ?').run(yearsAgo(15), idOf(teen));
  assert.throws(() => addEntry(db, { userId: idOf(teen), kind: 'reward', amount: 100_00, ref: 'teen' }), /under 18/);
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

test('only one admin at a time pays a withdrawal, and each bank reference counts once', async () => {
  const [one, two, asha, bina] = [await admin(), await admin(), await register('Asha'), await register('Bina')];
  for (const u of [asha, bina]) {
    addEntry(db, { userId: idOf(u), kind: 'reward', amount: 500_00, ref: `claim${u.snapname}` });
    assert.equal((await withdraw(u, 500_00)).status, 201);
  }
  const list = async (u: User) => (await call('GET', '/admin/wallet/withdrawals', undefined, u.token)).body.withdrawals as { id: number; to: unknown; paying: unknown; author: { snapname: string } }[];
  const of = async (u: User, who: User) => (await list(u)).find((w) => w.author.snapname === who.snapname)!;
  const [a, b] = [(await of(one, asha)).id, (await of(one, bina)).id];
  const claim = async (u: User, id: number, method = 'POST') => (await call(method, `/admin/wallet/withdrawals/${id}/claim`, {}, u.token)).status;
  const paid = async (u: User, id: number, note: string) => (await call('POST', `/admin/wallet/withdrawals/${id}`, { status: 'paid', note }, u.token)).status;

  assert.deepEqual((await Promise.all([claim(one, a), claim(two, a)])).sort(), [200, 409]);
  const [mine, other] = (await of(one, asha)).to ? [one, two] : [two, one];
  assert.deepEqual([(await of(mine, asha)).to, (await of(other, asha)).to], [UPI, null]);
  assert.deepEqual((await of(other, asha)).paying, { me: false, snapname: mine.snapname, canTakeOver: false });
  assert.equal(await paid(other, a, 'UTR 900'), 409);
  await claim(other, a, 'DELETE'); // not theirs to let go
  assert.equal(await claim(other, a), 409);
  await claim(mine, a, 'DELETE');
  assert.equal(await claim(other, a), 200);
  db.prepare('UPDATE withdrawals SET claimed_at = claimed_at - 90000000 WHERE id = ?').run(a); // 25 hours ago
  assert.equal(await claim(mine, a), 409); // not before looking at the bank
  assert.equal((await call('POST', `/admin/wallet/withdrawals/${a}/claim`, { checkedBank: true }, mine.token)).status, 200);
  assert.equal(await paid(mine, a, 'UTR 900'), 200);
  assert.equal(await claim(other, a), 404);

  assert.equal(await claim(other, b), 200);
  assert.equal(await paid(other, b, 'utr 900'), 409);
  assert.equal(await paid(other, b, 'UTR 901'), 200);
});

test('a reward that was not given never looks as if it was', async () => {
  const [boss, asha, bina] = [await admin(), await register('Asha'), await register('Bina')];
  const give = (more: object) => call('POST', '/admin/wallet/rewards', { snapname: asha.snapname, amount: 100_00, note: 'Prize', key: 'same-key-1', ...more }, boss.token);
  assert.equal((await give({})).status, 201);
  assert.equal((await give({})).status, 201); // the same again: fine, counted once
  for (const other of [{ snapname: bina.snapname }, { amount: 200_00 }, { note: 'Another prize' }]) assert.equal((await give(other)).status, 409);
  assert.deepEqual([(await wallet(asha)).balance, (await wallet(bina)).balance], [100_00, 0]);
});

test('an account with money in it is only deleted when the person gives up that amount', async () => {
  const asha = await register('Asha');
  addEntry(db, { userId: idOf(asha), kind: 'reward', amount: 50_00, ref: 'leaving' });
  const remove = async (more = {}) => (await call('POST', '/users/me/delete', { password: 'secret123', ...more }, asha.token)).status;
  assert.deepEqual([await remove(), await remove({ giveUpBalance: 40_00 }), await remove({ giveUpBalance: 50_00 })], [409, 409, 204]);
});

test('rewards need a verified account, and an admin can’t leave in the middle of a payout', async () => {
  const [boss, second, asha] = [await admin(), await admin(), await register('Asha')];
  db.prepare('UPDATE users SET verified = 0 WHERE id = ?').run(idOf(asha));
  const reward = { snapname: asha.snapname, amount: 500_00, note: 'Prize', key: 'verified-only' };
  assert.equal((await call('POST', '/admin/wallet/rewards', reward, boss.token)).status, 404);
  db.prepare('UPDATE users SET verified = 1 WHERE id = ?').run(idOf(asha));
  assert.equal((await call('POST', '/admin/wallet/rewards', reward, boss.token)).status, 201);
  await withdraw(asha, 500_00);
  const { id } = db.prepare("SELECT id FROM withdrawals WHERE user_id = ? AND status = 'pending'").get(idOf(asha)) as { id: number };
  await call('POST', `/admin/wallet/withdrawals/${id}/claim`, {}, boss.token);
  const leave = async () => (await call('POST', '/users/me/delete', { password: 'secret123' }, boss.token)).status;
  assert.equal(await leave(), 409);
  await call('DELETE', `/admin/wallet/withdrawals/${id}/claim`, undefined, boss.token);
  assert.equal(await leave(), 204);
  await call('POST', `/admin/wallet/withdrawals/${id}/claim`, {}, second.token);
  await call('POST', `/admin/wallet/withdrawals/${id}`, { status: 'paid', note: 'UTR 777' }, second.token);
  const log = db.prepare("SELECT action FROM moderation_log WHERE target_type = 'withdrawal' AND target_id = ? ORDER BY id").all(id) as { action: string }[];
  assert.deepEqual(log.map((x) => x.action), ['payout:claim', 'payout:let_go', 'payout:claim', 'payout:paid']);
});
