import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { grantAwards } from './awards.ts';
import { runContests } from './contests.ts';
import { makeCutouts } from './cutout.ts';
import { openDb } from './db.ts';
import { otpSender } from './lib.ts';
import { pickFrame } from './routes/famebox.ts';
import { rankStars } from './snapstars.ts';

const port = Number(process.env.PORT ?? 4000);
// Only `npm run dev` sends login codes back to the app. A server started any other way never does, even if NODE_ENV was forgotten.
const isDev = process.env.NODE_ENV !== 'production' && process.env.npm_lifecycle_event === 'dev';
const sendOtp = otpSender(isDev);
const db = openDb(resolve(process.env.DB_FILE ?? 'data/youthsnap.db'));
const uploadDir = resolve(process.env.UPLOAD_DIR ?? 'uploads');
const app = createApp(db, { uploadDir, sendOtp, exposeDevOtp: isDev, trustProxy: Number(process.env.TRUST_PROXY ?? 0) });

app.listen(port, () => console.log(`YouthSnap API on http://localhost:${port}${isDev ? ' (dev: OTPs returned in responses)' : ''}`));

const repeat = (job: () => void, minutes: number) => {
  const run = () => {
    try {
      job();
    } catch (err) {
      console.error(err);
    }
  };
  run();
  setInterval(run, minutes * 60_000);
};
repeat(() => grantAwards(db), 10);
repeat(() => rankStars(db), 60);
repeat(() => runContests(db), 1);
repeat(() => {
  pickFrame(db);
  makeCutouts(db, uploadDir).catch(console.error);
}, 1);
