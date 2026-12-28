import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { openDb, type DB } from '../src/db.ts';
import { BETA_PLACES, createInvitation, shown } from '../src/invitations.ts';
import { addEntry } from '../src/wallet.ts';
import { yearsAgo } from './helpers.ts';

/** A server as it runs during the first test. */
let base = '';
let db: DB;
let stop = () => {};
const mails: string[][] = [];
let mailBroken = false;
const sendMail = async (...mail: string[]) => {
  if (mailBroken) throw new Error('busy');
  mails.push(mail);
};
before(async () => {
  db = openDb(':memory:');
  const server = createApp(db, { uploadDir: mkdtempSync(join(tmpdir(), 'ys-')), exposeDevOtp: true, sendOtp: () => {}, sendMail, beta: true }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  stop = () => server.close();
});
after(() => stop());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
let seq = 0;
const person = (invitation: string, more: object = {}) => {
  const snapname = `tester${++seq}`;
  return { firstName: 'Asha', lastName: 'Patil', email: `${snapname}@example.com`, mobile: `91234${String(seq).padStart(5, '0')}`, snapname, password: 'secret123', dob: yearsAgo(20), acceptTerms: true, invitation, ...more };
};
const invite = () => shown(createInvitation(db, 'Asha', null).code);
const verify = (r: { body: { userId: number; devCode: string } }) => call('POST', '/auth/verify', { userId: r.body.userId, code: r.body.devCode });
async function join_(code = invite()) {
  const p = person(code);
  const { status, body } = await verify(await call('POST', '/auth/signup', p));
  assert.equal(status, 200);
  return { ...p, token: body.token as string, id: body.user.id as number };
}
const boss = async () => {
  const b = await join_();
  db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(b.id);
  return b;
};

test('only an invited adult gets in, and an invitation works once', async () => {
  assert.deepEqual((await call('GET', '/auth/start')).body, { inviteOnly: true, minAge: 18 });
  const { invitation, ...without } = person('');
  assert.equal((await call('POST', '/auth/signup', without)).status, 403);
  assert.equal((await call('POST', '/auth/signup', person('ABCD-EFGH'))).status, 403);
  const code = invite();
  assert.equal((await call('POST', '/auth/signup', person(code, { dob: yearsAgo(17) }))).status, 400);

  // Two people with the same code: both get this far, the first one with the right SMS code has it.
  const typed = code.toLowerCase().replace('-', ' ');
  assert.equal((await call('POST', '/auth/invitation', { code: typed })).status, 200);
  const one = await call('POST', '/auth/signup', person(typed));
  const two = await call('POST', '/auth/signup', person(code));
  assert.equal((await verify(one)).status, 200);
  assert.equal((await verify(two)).status, 403);
  assert.equal((db.prepare('SELECT verified FROM users WHERE id = ?').get(two.body.userId) as { verified: number }).verified, 0);
  assert.equal((await call('POST', '/auth/invitation', { code })).status, 403);
});

test('an expired, renewed or taken back invitation does not work', async () => {
  const admin = await boss();
  const code = invite();
  const id = (db.prepare('SELECT MAX(id) id FROM invitations').get() as { id: number }).id;
  db.prepare("UPDATE invitations SET expires_at = datetime('now', '-1 minute') WHERE id = ?").run(id);
  assert.equal((await call('POST', '/auth/signup', person(code))).status, 403);

  assert.equal((await call('POST', `/admin/invitations/${id}/renew`, undefined, admin.token)).status, 200);
  assert.equal((await call('POST', '/auth/signup', person(code))).status, 403, 'the old code');
  const list = async () => (await call('GET', '/admin/invitations', undefined, admin.token)).body.invitations as { id: number; code: string; state: string }[];
  const fresh = (await list()).find((i) => i.id === id)!;
  assert.equal(fresh.state, 'open');
  // Signed up, but the invitation changes before the code from the SMS is entered.
  const waiting = await call('POST', '/auth/signup', person(fresh.code));
  await call('POST', `/admin/invitations/${id}/renew`, undefined, admin.token);
  assert.equal((await verify(waiting)).status, 403);
  assert.equal((await call('DELETE', `/admin/invitations/${id}`, undefined, admin.token)).status, 204);
  assert.ok(!(await list()).some((i) => i.id === id));
});

test('only admins see invitations, and there are only so many places', async () => {
  const admin = await boss();
  const guest = await join_();
  assert.equal((await call('GET', '/admin/invitations', undefined, guest.token)).status, 404);
  const used = (db.prepare('SELECT id FROM invitations WHERE used_by = ?').get(guest.id) as { id: number }).id;
  assert.equal((await call('DELETE', `/admin/invitations/${used}`, undefined, admin.token)).status, 404, 'somebody joined with it');
  let made = 0;
  while ((await call('POST', '/admin/invitations', { name: 'Ravi' }, admin.token)).status === 201) made++;
  const { n } = db.prepare("SELECT COUNT(*) n FROM invitations WHERE used_at IS NOT NULL OR expires_at > datetime('now')").get() as { n: number };
  assert.ok(made > 0);
  assert.equal(n, BETA_PLACES);
  db.exec('DELETE FROM invitations WHERE used_at IS NULL');
});

test('no withdrawals and no prizes; nobody under 18 earns', async () => {
  const admin = await boss();
  const guest = await join_();
  addEntry(db, { userId: guest.id, kind: 'reward', amount: 500_00, ref: 'beta-1' });
  const wallet = (await call('GET', '/wallet', undefined, guest.token)).body;
  assert.equal(wallet.balance, 500_00);
  assert.equal(wallet.withdrawalsOff, true);
  for (const path of ['/wallet/withdraw/code', '/wallet/withdraw']) assert.equal((await call('POST', path, {}, guest.token)).status, 403);
  assert.equal((await call('POST', '/admin/wallet/rewards', { snapname: guest.snapname, amount: 100_00, note: 'Prize', key: 'beta-key-1' }, admin.token)).status, 403);

  const { id } = (await call('POST', '/admin/contests', { kind: 'nation' }, admin.token)).body;
  assert.equal((await call('PATCH', `/admin/contests/${id}`, { prize: 'A phone' }, admin.token)).status, 403);
  db.prepare("UPDATE contests SET prize = 'A phone', sponsor = 'Shop' WHERE id = ?").run(id);
  assert.equal((await call('GET', `/contests/${id}`, undefined, guest.token)).body.contest.prize, null);

  db.prepare('UPDATE users SET dob = ? WHERE id = ?').run(yearsAgo(16), guest.id);
  assert.throws(() => addEntry(db, { userId: guest.id, kind: 'gift', amount: 100_00, ref: 'beta-2' }), /under 18/);
});

test('an invitation is emailed, and the address is forgotten once the person has joined', async () => {
  const admin = await boss();
  const make = (email: string) => call('POST', '/admin/invitations', { name: 'Ravi', email }, admin.token);
  assert.equal((await make('not an address')).status, 400);
  assert.equal((await make('')).body.emailed, false);
  const { id, emailed } = (await make('ravi@mail.in')).body;
  assert.equal(emailed, true);
  const [to, , text] = mails.at(-1)!;
  assert.equal(to, 'ravi@mail.in');
  const row = () => db.prepare('SELECT * FROM invitations WHERE id = ?').get(id) as { code: string; email: string | null };
  assert.ok(text.includes(shown(row().code)));
  await join_(row().code);
  assert.equal(row().email, null);

  // The invitation is there all the same, to be copied.
  mailBroken = true;
  const failed = await make('mira@mail.in');
  assert.equal(failed.status, 502);
  assert.ok(db.prepare("SELECT 1 FROM invitations WHERE email = 'mira@mail.in'").get());
});
