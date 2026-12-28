import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { grantAwards } from './awards.ts';
import { openDb } from './db.ts';

const port = Number(process.env.PORT ?? 4000);
const isProd = process.env.NODE_ENV === 'production';
const db = openDb(resolve(process.env.DB_FILE ?? 'data/youthsnap.db'));
const app = createApp(db, { uploadDir: resolve(process.env.UPLOAD_DIR ?? 'uploads'), exposeDevOtp: !isProd, trustProxy: Number(process.env.TRUST_PROXY ?? 0) });

app.listen(port, () => console.log(`YouthSnap API on http://localhost:${port}${isProd ? '' : ' (dev: OTPs returned in responses)'}`));

const award = () => {
  try {
    grantAwards(db);
  } catch (err) {
    console.error(err);
  }
};
award();
setInterval(award, 10 * 60_000);
