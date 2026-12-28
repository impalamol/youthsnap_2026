import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mailFrom, mailOtp } from '../src/mail.ts';
import { otpSender } from '../src/lib.ts';

test('codes go by email, are tried twice, and never end up in the log', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const sent: string[][] = [];
  let broken = 1;
  const send = mailOtp(async (...mail) => {
    if (broken-- > 0) throw new Error('busy');
    sent.push(mail);
  });
  const settle = () => new Promise((r) => setTimeout(r, 10));
  send({ email: 'asha@mail.in' }, '123456', 'verify');
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'asha@mail.in');
  assert.ok(!sent[0][1].includes('123456'), 'the subject shows on a locked phone');
  assert.match(sent[0][2], /123456[\s\S]*10 minutes/);

  broken = 2;
  send({ email: 'asha@mail.in' }, '654321', 'reset');
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(log.mock.callCount(), 1);
  assert.ok(!String(log.mock.calls[0].arguments).includes('654321'));
});

test('a real server does not start without email, or with half of it', async () => {
  assert.equal(mailFrom({}), null);
  assert.throws(() => mailFrom({ MAIL_HOST: 'smtp.gmail.com' }), /half set up/);
  assert.throws(() => otpSender(false, null), /email/i);
  const send = mailFrom({ MAIL_HOST: 'localhost', MAIL_PORT: '1', MAIL_USER: 'a', MAIL_PASSWORD: 'b' })!;
  await send('aarav@example.com', 'x', 'y'); // the demo people: nothing is sent
});
