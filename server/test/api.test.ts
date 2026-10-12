import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { ageOn, extractHashtags } from '../src/lib.ts';

let base = '';
let close: () => void;

before(async () => {
  const app = createApp(openDb(':memory:'), {
    uploadDir: mkdtempSync(join(tmpdir(), 'ys-')),
    exposeDevOtp: true,
    sendOtp: () => {},
  });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => close());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const yearsAgo = (n: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return d.toISOString().slice(0, 10);
};

let seq = 0;
async function register(first = 'Asha', dob = yearsAgo(20)) {
  seq++;
  const snapname = `${first.toLowerCase()}${seq}`;
  const signup = await call('POST', '/auth/signup', {
    firstName: first,
    lastName: 'Patil',
    email: `${snapname}@example.com`,
    mobile: `98765${String(seq).padStart(5, '0')}`,
    snapname,
    password: 'secret123',
    dob,
    acceptTerms: true,
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.body));
  const verify = await call('POST', '/auth/verify', { userId: signup.body.userId, code: signup.body.devCode });
  assert.equal(verify.status, 200);
  return { token: verify.body.token as string, snapname, user: verify.body.user };
}

describe('helpers', () => {
  test('ageOn counts birthdays correctly', () => {
    assert.equal(ageOn('2010-06-15', new Date('2023-06-14T12:00:00Z')), 12);
    assert.equal(ageOn('2010-06-15', new Date('2023-06-15T12:00:00Z')), 13);
  });
  test('hashtags work in Devanagari and English', () => {
    assert.deepEqual(extractHashtags('जय #महाराष्ट्र and #Pune_Rains #pune_rains'), ['महाराष्ट्र', 'pune_rains']);
  });
});

describe('registration', () => {
  test('rejects users under 13', async () => {
    const res = await call('POST', '/auth/signup', {
      firstName: 'Kid',
      lastName: 'X',
      email: 'kid@example.com',
      mobile: '9000000001',
      snapname: 'kid.x',
      password: 'secret123',
      dob: yearsAgo(12),
      acceptTerms: true,
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /13/);
  });

  test('flags 13–17 year olds as minors', async () => {
    const { user } = await register('Teen', yearsAgo(15));
    assert.equal(user.isMinor, true);
  });

  test('requires accepting the terms', async () => {
    const res = await call('POST', '/auth/signup', {
      firstName: 'A', lastName: 'B', email: 'ab@example.com', mobile: '9000000002',
      snapname: 'abab', password: 'secret123', dob: yearsAgo(20), acceptTerms: false,
    });
    assert.equal(res.status, 400);
  });

  test('blocks login until verified, then logs in by snapname, email or mobile', async () => {
    const signup = await call('POST', '/auth/signup', {
      firstName: 'Ravi', lastName: 'K', email: 'ravi@example.com', mobile: '9111111111',
      snapname: 'ravi.k', password: 'secret123', dob: yearsAgo(19), acceptTerms: true,
    });
    const blocked = await call('POST', '/auth/login', { identifier: 'ravi.k', password: 'secret123' });
    assert.equal(blocked.status, 403);
    await call('POST', '/auth/verify', { userId: signup.body.userId, code: blocked.body.devCode });
    for (const identifier of ['ravi.k', 'RAVI@example.com', '9111111111']) {
      const ok = await call('POST', '/auth/login', { identifier, password: 'secret123' });
      assert.equal(ok.status, 200, identifier);
    }
    const bad = await call('POST', '/auth/login', { identifier: 'ravi.k', password: 'nope1234' });
    assert.equal(bad.status, 401);
  });

  test('snapname suggestions skip taken names', async () => {
    const { snapname } = await register('Meera');
    const res = await call('GET', `/auth/snapname-suggestions?first=Meera&last=Patil`);
    assert.ok(res.body.suggestions.length >= 3);
    assert.ok(!res.body.suggestions.includes(snapname));
  });

  test('password reset with OTP signs out old sessions', async () => {
    const { token, snapname } = await register('Neha');
    const forgot = await call('POST', '/auth/forgot', { identifier: snapname });
    const wrong = await call('POST', '/auth/reset', { identifier: snapname, code: '000000', newPassword: 'newpass123' });
    assert.equal(wrong.status, 400);
    const reset = await call('POST', '/auth/reset', { identifier: snapname, code: forgot.body.devCode, newPassword: 'newpass123' });
    assert.equal(reset.status, 200);
    assert.equal((await call('GET', '/users/me', undefined, token)).status, 401);
    assert.equal((await call('POST', '/auth/login', { identifier: snapname, password: 'newpass123' })).status, 200);
  });
});

describe('posts', () => {
  test('feed shows followed users; likes show who you follow', async () => {
    const a = await register('Arjun');
    const b = await register('Bela');
    const c = await register('Chirag');
    const created = await call('POST', '/posts', { kind: 'text', body: 'Hello #YouthSnap' }, a.token);
    assert.equal(created.status, 201);
    const postId = created.body.post.id;

    assert.equal((await call('GET', '/posts/feed', undefined, c.token)).body.posts.some((p: { id: number }) => p.id === postId), false);
    await call('POST', `/users/${a.snapname}/follow`, undefined, c.token);
    await call('POST', `/users/${b.snapname}/follow`, undefined, c.token);
    await call('POST', `/posts/${postId}/react`, { value: 1 }, b.token);

    const feed = await call('GET', '/posts/feed', undefined, c.token);
    const post = feed.body.posts.find((p: { id: number }) => p.id === postId);
    assert.equal(post.likes, 1);
    assert.deepEqual(post.likedByFollowing, [b.snapname]);

    const tag = await call('GET', '/posts/hashtag/youthsnap', undefined, c.token);
    assert.equal(tag.body.postCount >= 1, true);

    const notifs = await call('GET', '/notifications', undefined, a.token);
    assert.deepEqual(notifs.body.notifications.map((n: { type: string }) => n.type).sort(), ['follow', 'like']);
  });

  test('post controller hides views and blocks disabled actions', async () => {
    const a = await register('Dev');
    const b = await register('Esha');
    const { body } = await call(
      'POST',
      '/posts',
      { kind: 'text', body: 'quiet post', controls: { views: false, comments: false } },
      a.token,
    );
    const id = body.post.id;
    await call('POST', `/posts/${id}/view`, undefined, b.token);
    assert.equal((await call('GET', `/posts/${id}`, undefined, b.token)).body.post.views, null);
    assert.equal((await call('GET', `/posts/${id}`, undefined, a.token)).body.post.views, 1);
    assert.equal((await call('POST', `/posts/${id}/comments`, { body: 'hi' }, b.token)).status, 400);
    assert.equal((await call('POST', `/posts/${id}/react`, { value: -1 }, b.token)).status, 400);
    assert.equal((await call('PATCH', `/posts/${id}/controls`, { comments: true }, b.token)).status, 403);
  });

  test('private comments are visible only to the commenter and the post author', async () => {
    const author = await register('Farah');
    const commenter = await register('Gopal');
    const stranger = await register('Hari');
    const { body } = await call('POST', '/posts', { kind: 'text', body: 'ask me anything' }, author.token);
    const id = body.post.id;
    await call('POST', `/posts/${id}/comments`, { body: 'public hi' }, commenter.token);
    await call('POST', `/posts/${id}/comments`, { body: 'secret', isPrivate: true }, commenter.token);

    const visible = async (token: string) =>
      (await call('GET', `/posts/${id}/comments`, undefined, token)).body.comments.map((c: { body: string }) => c.body);
    assert.deepEqual(await visible(author.token), ['public hi', 'secret']);
    assert.deepEqual(await visible(commenter.token), ['public hi', 'secret']);
    assert.deepEqual(await visible(stranger.token), ['public hi']);
    assert.equal((await call('GET', `/posts/${id}`, undefined, stranger.token)).body.post.commentCount, 1);
  });

  test('blocking hides users and their posts both ways', async () => {
    const a = await register('Ishan');
    const b = await register('Jaya');
    const { body } = await call('POST', '/posts', { kind: 'text', body: 'block me' }, a.token);
    await call('POST', `/users/${a.snapname}/block`, undefined, b.token);
    assert.equal((await call('GET', `/posts/${body.post.id}`, undefined, b.token)).status, 404);
    assert.equal((await call('GET', `/users/${b.snapname}`, undefined, a.token)).status, 404);
  });

  test('rejects more than 30 hashtags', async () => {
    const a = await register('Kiran');
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ');
    assert.equal((await call('POST', '/posts', { kind: 'text', body: tags }, a.token)).status, 400);
  });
});

describe('discussions', () => {
  test('debates require a side and count both sides', async () => {
    const a = await register('Lata');
    const b = await register('Mohan');
    const created = await call('POST', '/discussions', { kind: 'debate', topic: 'Online classes are better than offline' }, a.token);
    const id = created.body.discussion.id;
    assert.equal((await call('POST', `/discussions/${id}/replies`, { body: 'no side' }, b.token)).status, 400);
    await call('POST', `/discussions/${id}/replies`, { body: 'Flexible!', stance: 'with' }, b.token);
    await call('POST', `/discussions/${id}/replies`, { body: 'Miss friends', stance: 'against' }, a.token);
    const detail = await call('GET', `/discussions/${id}`, undefined, b.token);
    assert.equal(detail.body.discussion.withCount, 1);
    assert.equal(detail.body.discussion.againstCount, 1);

    const replyId = detail.body.replies[0].id;
    assert.equal((await call('POST', `/discussions/${id}/replies/${replyId}/vote`, undefined, a.token)).body.voted, true);
    assert.equal((await call('POST', `/discussions/${id}/replies/${replyId}/vote`, undefined, a.token)).body.voted, false);

    assert.equal((await call('POST', `/discussions/${id}/end`, undefined, b.token)).status, 403);
    await call('POST', `/discussions/${id}/end`, undefined, a.token);
    assert.equal((await call('POST', `/discussions/${id}/replies`, { body: 'late', stance: 'with' }, b.token)).status, 400);
  });

  test('followers-only discussions are hidden from non-followers', async () => {
    const a = await register('Nikhil');
    const fan = await register('Ojas');
    const other = await register('Pooja');
    await call('POST', `/users/${a.snapname}/follow`, undefined, fan.token);
    const { body } = await call('POST', '/discussions', { kind: 'general', topic: 'Weekend plans?', visibility: 'followers' }, a.token);
    assert.equal((await call('GET', `/discussions/${body.discussion.id}`, undefined, fan.token)).status, 200);
    assert.equal((await call('GET', `/discussions/${body.discussion.id}`, undefined, other.token)).status, 404);
  });
});
