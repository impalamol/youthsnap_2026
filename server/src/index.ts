import { resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { otpSender } from './lib.ts';
import { mailFrom, mailOtp } from './mail.ts';

const port = Number(process.env.PORT ?? 4000);
// Only `npm run dev` without email sends login codes back to the app. A server started any other way never does, even if NODE_ENV was forgotten.
const isDev = process.env.NODE_ENV !== 'production' && process.env.npm_lifecycle_event === 'dev';
const mail = mailFrom(process.env);
const sendOtp = otpSender(isDev, mail && mailOtp(mail));
const dbFile = resolve(process.env.DB_FILE ?? 'data/youthsnap.db');
const db = openDb(dbFile);
/** The first test: invited adults only, no withdrawals, no prizes. Stays on until it is switched off on purpose. */
const beta = process.env.BETA !== 'off';
const uploadDir = resolve(process.env.UPLOAD_DIR ?? 'uploads');
const app = createApp(db, { uploadDir, sendOtp, sendMail: mail, signMedia: true, exposeDevOtp: isDev && !mail, trustProxy: Number(process.env.TRUST_PROXY ?? 0), beta });

app.listen(port, () => console.log(`YouthSnap API on http://localhost:${port}${mail ? ' (codes are emailed)' : ' (dev: codes are shown in the app)'}`));

// Awards, contests, FameBox and SnapStars, see jobs.ts.
const jobs = new Worker(new URL('./jobs.ts', import.meta.url), { workerData: { file: dbFile, uploadDir } });
jobs.on('error', (err) => {
  console.error('The background jobs stopped:', err);
  process.exit(1); // started again as a whole, instead of running without them unnoticed
});
