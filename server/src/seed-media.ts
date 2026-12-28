/**
 * Adds demo stories and reels to the seeded dev database. Safe to re-run: stories expire
 * after 24 hours, so run `npm run seed:media` again whenever the story tray is empty.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDb, tx, type DB } from './db.ts';
import { extractHashtags } from './lib.ts';
import { STORY_PHOTO_MS } from './routes/stories.ts';

// Short public test clips (10 s, ~1 MB each).
const clip = (path: string) => `https://test-videos.co.uk/vids/${path}`;
const BUNNY = clip('bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4');
const JELLYFISH = clip('jellyfish/mp4/h264/360/Jellyfish_360_10s_1MB.mp4');
const SINTEL = clip('sintel/mp4/h264/360/Sintel_360_10s_1MB.mp4');

const stories: { by: string; media: string; type: 'image' | 'video'; caption: string }[] = [
  { by: 'saanvi.k', media: 'https://picsum.photos/seed/ys-story-1/720/1280', type: 'image', caption: 'Morning at the fort ⛰️' },
  { by: 'saanvi.k', media: 'https://picsum.photos/seed/ys-story-2/720/1280', type: 'image', caption: 'Vada pav break 😋' },
  { by: 'ananya.bose', media: JELLYFISH, type: 'video', caption: 'Aquarium vibes 🪼' },
  { by: 'ananya.bose', media: 'https://picsum.photos/seed/ys-story-3/720/1280', type: 'image', caption: '' },
  { by: 'ishaan_m', media: 'https://picsum.photos/seed/ys-story-4/720/1280', type: 'image', caption: 'Office view today' },
  { by: 'kabir.s', media: 'https://picsum.photos/seed/ys-story-5/720/1280', type: 'image', caption: 'Practice match 🏏' },
];

const reels: { by: string; media: string; body: string }[] = [
  { by: 'ananya.bose', media: SINTEL, body: 'Trying a new dance step 💃 #ShowTheWorld #Dance' },
  { by: 'kabir.s', media: BUNNY, body: 'When the exam results are out 😂 #Comedy #ShowTheWorld' },
  { by: 'saanvi.k', media: JELLYFISH, body: 'Calm vibes only 🌊 #Relax' },
];

const challenges: { by: string; title: string; description: string; tags: string; type: 'video' | 'photo' | 'any' }[] = [
  { by: 'ananya.bose', title: 'One-minute dance off 💃', description: 'Any style, one minute, full energy!', tags: 'danceoff showtheworld', type: 'video' },
  { by: 'saanvi.k', title: 'Your city at sunrise', description: 'Wake up early once and show us your city.', tags: 'sunrisecity', type: 'photo' },
];

export function seedMedia(db: DB) {
  const userId = (snap: string) => (db.prepare('SELECT id FROM users WHERE snapname = ?').get(snap) as { id: number } | undefined)?.id;
  if (!userId('saanvi.k')) {
    console.log('Demo users not found — run `npm run seed` first.');
    return;
  }

  tx(db, () => {
    let added = 0;
    for (const s of stories) {
      const id = userId(s.by)!;
      const active = db.prepare("SELECT 1 FROM stories WHERE author_id = ? AND media_url = ? AND expires_at > datetime('now')").get(id, s.media);
      if (active) continue;
      db.prepare('INSERT INTO stories (author_id, media_url, media_type, caption, duration_ms) VALUES (?, ?, ?, ?, ?)').run(
        id,
        s.media,
        s.type,
        s.caption,
        s.type === 'image' ? STORY_PHOTO_MS : 10_000,
      );
      added++;
    }

    let reelsAdded = 0;
    for (const r of reels) {
      const id = userId(r.by)!;
      if (db.prepare("SELECT 1 FROM posts WHERE author_id = ? AND kind = 'video' AND media_url = ?").get(id, r.media)) continue;
      const { lastInsertRowid } = db
        .prepare("INSERT INTO posts (author_id, kind, body, media_url, duration_ms, media_aspect, view_count) VALUES (?, 'video', ?, ?, 10000, 1.778, ?)")
        .run(id, r.body, r.media, 200 + Math.floor(Math.random() * 3000));
      for (const tag of extractHashtags(r.body)) {
        db.prepare('INSERT OR IGNORE INTO post_hashtags (post_id, tag) VALUES (?, ?)').run(lastInsertRowid, tag);
      }
      reelsAdded++;
    }
    for (const c of challenges) {
      const id = userId(c.by)!;
      if (db.prepare("SELECT 1 FROM challenges WHERE author_id = ? AND title = ? AND ends_at > datetime('now')").get(id, c.title)) continue;
      db.prepare(
        "INSERT INTO challenges (author_id, title, description, hashtags, type, ends_at) VALUES (?, ?, ?, ?, ?, datetime('now', '+14 days'))",
      ).run(id, c.title, c.description, c.tags, c.type);
    }
    console.log(`Added ${added} demo stories and ${reelsAdded} demo reels.`);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedMedia(openDb(resolve(process.env.DB_FILE ?? 'data/youthsnap.db')));
}
