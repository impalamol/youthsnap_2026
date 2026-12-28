/** Tries the email settings: npm run mail:test -- you@example.com */
import { mailFrom } from './mail.ts';

const to = process.argv[2];
if (!to?.includes('@')) throw new Error('Write an address: npm run mail:test -- name@gmail.com');
const send = mailFrom(process.env);
if (!send) console.log('Email is not set up yet: fill in the file server/.env, see .env.example.');
else {
  await send(to, 'YouthSnap can send email', 'This is a test from your YouthSnap server. Codes and invitations can be sent now.').then(
    () => console.log(`Sent to ${to}. Look in Spam too.`),
    (err: Error) => console.log(`Not sent: ${err.message}`),
  );
  process.exit();
}
