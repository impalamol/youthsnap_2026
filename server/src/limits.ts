import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './lib.ts';

const MINUTE = 60_000;

/**
 * Counts events per key in a fixed time window. Kept in memory: enough for one server process.
 * Move it to a shared store (e.g. Redis) when the API runs on more than one.
 */
export class Limiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  private max: number;
  private windowMs: number;
  private now: () => number;

  constructor(max: number, windowMs: number, now: () => number = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
  }

  /** Throws 429 when the key has used up its allowance. */
  check(key: string) {
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt <= this.now() || hit.count < this.max) return;
    const minutes = Math.ceil((hit.resetAt - this.now()) / MINUTE);
    throw new HttpError(429, `Too many tries. Please wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} and try again.`);
  }

  add(key: string) {
    const now = this.now();
    if (this.hits.size > 10_000) for (const [k, h] of this.hits) if (h.resetAt <= now) this.hits.delete(k);
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt <= now) this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
    else hit.count++;
  }

  /** check + add, for things where every request counts. */
  use(key: string) {
    this.check(key);
    this.add(key);
  }

  clear(key: string) {
    this.hits.delete(key);
  }
}

/**
 * Limits for the /auth routes. Per-network limits are loose on purpose: a college Wi-Fi or an
 * Indian mobile network can put thousands of people behind one address.
 */
export const authLimits = () => ({
  /** Wrong passwords for one account from one network. Keeps a stranger from locking the owner out. */
  loginHere: new Limiter(10, 15 * MINUTE),
  /** Wrong passwords for one account from anywhere. */
  loginAnywhere: new Limiter(100, 60 * MINUTE),
  /** Wrong passwords from one network, across accounts. */
  loginNetwork: new Limiter(300, 15 * MINUTE),
  /** Codes sent to one account: nobody's inbox may be flooded. */
  sendCode: new Limiter(5, 15 * MINUTE),
  /** Wrong codes for one account, counted across resends (each code also dies after 5 wrong tries). */
  wrongCode: new Limiter(15, 60 * MINUTE),
  /** Wrong current passwords while changing it. */
  changePassword: new Limiter(10, 15 * MINUTE),
  /** New accounts from one network. Mistakes in the form don't count. */
  signupNetwork: new Limiter(500, 60 * MINUTE),
  /** Wrong invitation codes from one network. */
  wrongInvitation: new Limiter(100, 60 * MINUTE),
  /** "Already registered" answers for one network, so nobody can test long lists of numbers. */
  signupTaken: new Limiter(300, 60 * MINUTE),
});

/**
 * How much one account can do, to stop spam and full disks. Far above what a person does by hand.
 * The first matching line counts.
 */
export function writeLimits() {
  const HOUR = 60 * MINUTE;
  const rules: [method: string, path: RegExp, limit: Limiter][] = [
    ['POST', /^\/uploads$/, new Limiter(200, HOUR)],
    ['POST', /^\/(posts|stories)$/, new Limiter(100, HOUR)],
    ['POST', /^\/(discussions|challenges|reminders|tags\/groups)$/, new Limiter(60, HOUR)],
    ['POST', /^\/messages\/\d+$/, new Limiter(300, 10 * MINUTE)],
    ['POST', /^\/(posts|stories)\/\d+\/comments$|^\/discussions\/\d+\/replies$/, new Limiter(200, HOUR)],
    ['POST', /^\/users\/[^/]+\/follow$|^\/buddies\/[^/]+$|^\/discussions\/\d+\/invites$|^\/messages\/with\/[^/]+$/, new Limiter(300, HOUR)],
    ['POST', /^\/reports$/, new Limiter(60, HOUR)],
    ['POST', /^\/feedback$/, new Limiter(5, HOUR)],
  ];
  // Everything one account does, so a script can't copy the whole app or hammer it. The app itself asks a few times a minute.
  const changes = new Limiter(1000, 10 * MINUTE);
  const reads = new Limiter(3000, 10 * MINUTE);
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.userId) {
      (['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? reads : changes).use(String(req.userId));
      const path = req.path.length > 1 ? req.path.replace(/\/+$/, '').toLowerCase() : req.path;
      rules.find(([method, pattern]) => method === req.method && pattern.test(path))?.[2].use(String(req.userId));
    }
    next();
  };
}
