import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register } from './helpers.ts';

test('a survey: one vote each, the split stays hidden until you vote or it ends', async () => {
  const [author, voter, other] = [await register('Asker'), await register('Voter'), await register('Other')];
  const ask = (survey: unknown, body = 'Best street food?') => call('POST', '/posts', { kind: 'text', format: 'survey', body, survey }, author.token);
  assert.equal((await ask({ options: ['Misal'], days: 1 })).status, 400);
  assert.equal((await ask({ options: ['Misal', 'misal '], days: 1 })).status, 400);
  assert.equal((await ask({ options: ['Misal', 'Dosa'], days: 2 })).status, 400);
  assert.equal((await ask({ options: ['Misal', 'Dosa'], days: 1 }, '')).status, 400);
  assert.equal((await ask(undefined)).status, 400);

  const { post } = (await ask({ options: ['Misal', 'Dosa', 'Momo'], days: 3 })).body;
  const [misal, dosa] = post.survey.options;
  const seen = async (u: { token: string }) => (await call('GET', `/posts/${post.id}`, undefined, u.token)).body.post.survey;
  const vote = (u: { token: string }, optionId: number) => call('POST', `/posts/${post.id}/vote`, { optionId }, u.token);

  const voted = (await vote(voter, misal.id)).body.post.survey;
  assert.equal(voted.myVote, misal.id);
  assert.deepEqual(voted.options.map((o: { votes: number }) => o.votes), [1, 0, 0]);
  assert.equal((await vote(voter, dosa.id)).status, 400);
  assert.equal((await vote(other, 999_999)).status, 400);

  const hidden = await seen(other);
  assert.equal(hidden.total, 1);
  assert.deepEqual(hidden.options.map((o: { votes: null }) => o.votes), [null, null, null]);
  assert.deepEqual((await seen(author)).options.map((o: { votes: number }) => o.votes), [1, 0, 0]);
  assert.equal((await call('PATCH', `/posts/${post.id}`, { title: '', body: 'Worst street food?' }, author.token)).status, 400);

  db.prepare("UPDATE surveys SET ends_at = datetime('now', '-1 minute') WHERE post_id = ?").run(post.id);
  assert.equal((await vote(other, dosa.id)).status, 400);
  const over = await seen(other);
  assert.equal(over.ended, true);
  assert.equal(over.options[0].votes, 1);

  await call('POST', `/users/${other.snapname}/block`, {}, author.token);
  assert.equal((await vote(other, dosa.id)).status, 404);
  assert.equal((await call('DELETE', `/posts/${post.id}`, undefined, author.token)).status, 204);
});
