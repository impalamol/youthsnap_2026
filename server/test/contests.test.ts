import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextStart, runContests } from '../src/contests.ts';
import { call, db, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const at = (s: string) => Date.parse(s);
const told = async (u: User, type: string) => (await call('GET', '/notifications', undefined, u.token)).body.notifications.filter((n: { type: string }) => n.type === type).length;

test('Nation starts every six months and World every year, on the first Monday, Indian time', () => {
  assert.equal(nextStart('nation', at('2026-12-28T10:00:00Z')), at('2027-01-04T00:00:00+05:30'));
  assert.equal(nextStart('nation', at('2027-01-04T00:00:00+05:30')), at('2027-07-05T00:00:00+05:30'));
  assert.equal(nextStart('world', at('2026-12-28T10:00:00Z')), at('2027-10-04T00:00:00+05:30'));

  runContests(db, at('2027-01-03T12:00:00Z'));
  assert.equal((db.prepare('SELECT COUNT(*) n FROM contests').get() as { n: number }).n, 0);
  for (const t of ['2027-01-04T01:00:00+05:30', '2027-01-06T01:00:00+05:30', '2027-01-12T01:00:00+05:30']) runContests(db, at(t));
  assert.deepEqual({ ...(db.prepare('SELECT kind, starts_at, ends_at, closed FROM contests').get() as object) }, { kind: 'nation', starts_at: '2027-01-03 18:30:00', ends_at: '2027-01-10 18:30:00', closed: 1 });
  db.exec('DELETE FROM contests');
});

const setGender = (u: User, gender: string) => db.prepare('UPDATE users SET gender = ? WHERE snapname = ?').run(gender, u.snapname);
const follow = (u: User, who: User) => call('POST', `/users/${who.snapname}/follow`, undefined, u.token);
const makeAdmin = (u: User) => db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ?').run(u.snapname);

test('the 10 most followed women and men are chosen, everyone votes, and the winners are crowned', async () => {
  const women: User[] = [];
  for (let i = 0; i < 12; i++) women.push(await register('Woman'));
  const [host, man, secret, v1, v2, v3] = await Promise.all(['Host', 'Chetan', 'Secret', 'Vani', 'Viju', 'Veda'].map((n) => register(n)));
  const teen = await register('Tara', yearsAgo(15));
  await call('PATCH', '/users/me', { isPrivate: false }, teen.token);
  for (const u of [...women, secret, teen]) setGender(u, 'female');
  setGender(man, 'male');
  // women[0] has the most followers, the last two only one each; the teen and the private account have the most of all.
  for (const [i, u] of women.entries()) for (const f of [v1, v2, v3].slice(0, i < 1 ? 3 : i < 10 ? 2 : 1)) await follow(f, u);
  for (const u of [secret, teen]) for (const f of [v1, v2, v3, host]) await follow(f, u);
  await follow(v1, man);
  await call('PATCH', '/users/me', { isPrivate: true }, secret.token);

  assert.equal((await call('POST', '/admin/contests', { kind: 'nation' }, host.token)).status, 404);
  makeAdmin(host);
  const { id } = (await call('POST', '/admin/contests', { kind: 'nation', task: 'Plant a tree.', prize: 'A scooter', sponsor: 'Acme' }, host.token)).body;
  assert.equal((await call('POST', '/admin/contests', { kind: 'nation' }, host.token)).status, 409);
  const url = `/contests/${id}`;
  const entries = async (u: User, category = 'miss') => (await call('GET', `${url}/entries?category=${category}`, undefined, u.token)).body.entries as { id: number; votes: number | null; photos: string[]; user: { snapname: string } }[];
  const names = async (category?: string) => (await entries(v1, category)).map((e) => e.user.snapname).sort();
  assert.deepEqual(await names(), women.slice(0, 10).map((u) => u.snapname).sort());
  assert.deepEqual(await names('mr'), [man.snapname]);
  assert.deepEqual([await told(women[0], 'contest_nominated'), await told(women[11], 'contest_nominated'), await told(v1, 'contest_nation')], [1, 0, 1]);

  // Stepping out makes room for the next one, for good.
  const out = await call('POST', `${url}/decline`, undefined, women[0].token);
  assert.equal(out.status, 200);
  runContests(db);
  assert.deepEqual(await names(), women.slice(1, 11).map((u) => u.snapname).sort());
  assert.equal((await call('POST', `${url}/decline`, undefined, v1.token)).status, 400);

  const [a, b] = [women[1], women[2]];
  assert.equal((await call('POST', `${url}/photos`, { url: '/uploads/v.mp4' }, a.token)).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', `${url}/photos`, { url: `/uploads/p${i}.jpg` }, a.token)).status, 201);
  assert.equal((await call('POST', `${url}/photos`, { url: '/uploads/p6.jpg' }, a.token)).status, 400);
  assert.equal((await call('POST', `${url}/photos`, { url: '/uploads/p.jpg' }, v1.token)).status, 400); // not in the contest

  const list = await entries(v1);
  const idOf = (u: User) => list.find((e) => e.user.snapname === u.snapname)!.id;
  assert.equal(list.find((e) => e.id === idOf(a))!.photos.length, 5);
  const vote = async (u: User, entryId: number) => (await call('POST', `${url}/vote`, { entryId }, u.token)).status;
  assert.equal(await vote(a, idOf(a)), 400); // not for yourself
  for (const u of [v1, v2, teen]) assert.equal(await vote(u, idOf(a)), 200);
  for (const u of [v1, v2]) assert.equal(await vote(u, idOf(b)), 200); // both move their vote
  const [him] = await entries(v1, 'mr');
  assert.equal(await vote(v1, him.id), 200); // Mr. is a vote of its own
  assert.deepEqual((await call('GET', url, undefined, v1.token)).body.myVotes, { miss: idOf(b), mr: him.id });
  assert.ok((await entries(v1)).every((e) => e.votes === null)); // no numbers until the end

  assert.equal((await call('PATCH', `/admin${url}`, { prize: 'A car' }, host.token)).status, 200);
  db.prepare("UPDATE contests SET ends_at = datetime('now', '-1 minute') WHERE id = ?").run(id);
  assert.equal(await vote(v1, idOf(a)), 400);
  runContests(db);
  runContests(db);
  const done = (await call('GET', url, undefined, v1.token)).body.contest;
  assert.deepEqual([done.prize, done.sponsor, done.task], ['A car', 'Acme', 'Plant a tree.']);
  assert.deepEqual(done.winners.map((w: { category: string; user: { snapname: string } }) => [w.category, w.user.snapname]), [['miss', b.snapname], ['mr', man.snapname]]);
  assert.deepEqual((await entries(v1)).slice(0, 2).map((e) => [e.id, e.votes]), [[idOf(b), 2], [idOf(a), 1]]);
  assert.equal(await told(b, 'contest_won'), 1);
  const profile = (await call('GET', `/users/${b.snapname}`, undefined, v1.token)).body.user;
  assert.deepEqual([profile.crowns[0].kind, profile.crowns[0].category], ['nation', 'miss']);
});

test('somebody the team removes is gone, with the votes, and is not chosen again', async () => {
  const [host, bad, voter] = await Promise.all(['Host', 'Badri', 'Vani'].map((n) => register(n)));
  makeAdmin(host);
  setGender(bad, 'male');
  for (const u of [host, voter]) await follow(u, bad);
  const { id } = (await call('POST', '/admin/contests', { kind: 'world' }, host.token)).body;
  const men = async () => (await call('GET', `/contests/${id}/entries?category=mr`, undefined, voter.token)).body.entries as { id: number; user: { snapname: string } }[];
  const entryId = (await men()).find((e) => e.user.snapname === bad.snapname)!.id;
  assert.equal((await call('POST', `/contests/${id}/vote`, { entryId }, voter.token)).status, 200);
  assert.equal((await call('POST', '/reports', { targetType: 'contest_entry', targetId: entryId, reason: 'Not his photo' }, voter.token)).status, 201);
  const [report] = (await call('GET', '/admin/reports', undefined, host.token)).body.reports;
  assert.deepEqual([report.type, report.target.author.snapname], ['contest_entry', bad.snapname]);
  assert.equal((await call('POST', '/admin/reports/resolve', { type: 'contest_entry', id: entryId, action: 'remove' }, host.token)).status, 200);
  runContests(db);
  assert.ok(!(await men()).some((e) => e.user.snapname === bad.snapname));
  assert.deepEqual((await call('GET', `/contests/${id}`, undefined, voter.token)).body.myVotes, {});
});
