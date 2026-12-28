import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { createApp } from '../src/app.ts';
import { openDb, type DB } from '../src/db.ts';

/** Each test file gets its own server and in-memory database. */
export let base = '';
let close: () => void;
export let db: DB;

before(async () => {
  const app = createApp((db = openDb(':memory:')), {
    uploadDir: mkdtempSync(join(tmpdir(), 'ys-')),
    exposeDevOtp: true,
    sendOtp: () => {},
    previewLink: async (url) => (url.includes('none') ? null : { title: `Title of ${url}`, description: 'About it' }), // no network in tests
  });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => close());

export async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

export const yearsAgo = (n: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return d.toISOString().slice(0, 10);
};

let seq = 0;
export async function register(first = 'Asha', dob = yearsAgo(20)) {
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

/** What an admin does: opens the list and settles what is in it. */
export async function settle(token: string, what: { type: string; id: number; gone?: number; action: string; days?: number }) {
  const { reports } = (await call('GET', '/admin/reports', undefined, token)).body as { reports: { type: string; id: number; gone: number; upTo: number }[] };
  const upTo = reports.find((x) => x.type === what.type && x.id === what.id && x.gone === (what.gone ?? 0))?.upTo ?? 0;
  return call('POST', '/admin/reports/resolve', { ...what, upTo }, token);
}
