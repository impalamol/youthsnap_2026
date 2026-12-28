import { isMainThread, workerData } from 'node:worker_threads';
import { grantAwards } from './awards.ts';
import { runContests } from './contests.ts';
import { makeCutouts } from './cutout.ts';
import { openDb } from './db.ts';
import { pickFrame } from './routes/famebox.ts';
import { removeOldFiles } from './old-files.ts';
import { cleanSmallPhotos } from './small-photos.ts';
import { rankStars } from './snapstars.ts';

/** The work nobody waits for. On its own thread with its own connection, so the app never stands still meanwhile. */
if (!isMainThread) {
  const { file, uploadDir } = workerData as { file: string; uploadDir: string };
  const db = openDb(file);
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
  repeat(() => runContests(db), 1);
  repeat(() => {
    pickFrame(db);
    makeCutouts(db, uploadDir).catch(console.error);
  }, 1);
  repeat(() => grantAwards(db), 10);
  repeat(() => rankStars(db), 60);
  repeat(() => {
    removeOldFiles(db, uploadDir)
      .then(() => cleanSmallPhotos(uploadDir))
      .catch(console.error);
  }, 10);
}
