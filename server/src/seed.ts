/**
 * Fills the dev database with demo users and content.
 * Every seeded account uses the password below (development only).
 */
import { resolve } from 'node:path';
import { openDb, tx } from './db.ts';
import { ageOn, extractHashtags, hashPassword } from './lib.ts';
import { seedMedia } from './seed-media.ts';

export const SEED_PASSWORD = 'youthsnap123';

const users = [
  { first: 'Aarav', last: 'Deshmukh', snap: 'aarav.d', gender: 'male', native: 'आरव देशमुख', status: 'at_college', dob: '2004-03-12', bio: 'Final year engineering 🎓 Pune\nCricket on Sundays, chai every day ☕' },
  { first: 'Saanvi', last: 'Kulkarni', snap: 'saanvi.k', gender: 'female', native: 'सान्वी कुलकर्णी', status: 'travelling', dob: '2002-08-30', bio: 'Trekking the Sahyadris one fort at a time ⛰️\nPune · #Monsoon lover' },
  { first: 'Ishaan', last: 'Mehta', snap: 'ishaan_m', gender: 'male', native: 'ઈશાન મહેતા', status: 'at_office', dob: '1999-11-02', bio: 'New at my first job 💼 Ahmedabad\nSharing what I learn for freshers' },
  { first: 'Ananya', last: 'Bose', snap: 'ananya.bose', gender: 'female', native: 'অনন্যা বসু', status: 'dance', dob: '2005-01-21', bio: 'Dancer 💃 Kolkata\nDurga Puja countdown is always on' },
  { first: 'Kabir', last: 'Singh', snap: 'kabir.s', gender: 'male', native: 'ਕਬੀਰ ਸਿੰਘ', status: 'available', dob: '2011-06-05', bio: 'Dares, music and momos 🎧' },
];

const posts: { by: string; kind: 'text' | 'photo' | 'dare'; body: string; title?: string; media?: string }[] = [
  { by: 'saanvi.k', kind: 'photo', title: 'Sunrise at Sinhagad', body: 'Worth the 5am alarm 🌄 #Pune #Trek #मराठी', media: 'https://picsum.photos/seed/sinhagad/900/900' },
  { by: 'aarav.d', kind: 'text', body: 'Exams done! Who is up for cricket this Sunday? 🏏 #ExamsOver #Cricket' },
  { by: 'ananya.bose', kind: 'photo', title: 'Durga Puja prep', body: 'Pandal hopping list is ready 💃 #DurgaPuja #Kolkata', media: 'https://picsum.photos/seed/puja/900/700' },
  { by: 'ishaan_m', kind: 'text', body: 'First week at my first job. Tip for freshers: write everything down. #FirstJob #TipsAndTricks' },
  { by: 'kabir.s', kind: 'dare', body: 'I dare @aarav.d to finish a full plate of Kolhapuri misal without water 🌶️ #Dare' },
  { by: 'aarav.d', kind: 'photo', title: 'Campus chai', body: 'चहा आणि मित्र ☕ #CollegeLife #चहा', media: 'https://picsum.photos/seed/chai/900/900' },
  { by: 'saanvi.k', kind: 'text', body: 'Monsoon in Maharashtra hits different. #Monsoon #महाराष्ट्र' },
];

const follows: [string, string][] = [
  ['aarav.d', 'saanvi.k'], ['aarav.d', 'ananya.bose'], ['saanvi.k', 'aarav.d'], ['saanvi.k', 'ishaan_m'],
  ['ishaan_m', 'saanvi.k'], ['ananya.bose', 'saanvi.k'], ['kabir.s', 'aarav.d'], ['kabir.s', 'saanvi.k'],
];

const db = openDb(resolve(process.env.DB_FILE ?? 'data/youthsnap.db'));
if (db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  console.log('Database already has users — skipping seed. Delete data/ to reseed.');
  process.exit(0);
}

tx(db, () => {
  const ids = new Map<string, number>();
  const hash = hashPassword(SEED_PASSWORD);
  users.forEach((u, i) => {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO users (first_name, last_name, email, mobile, snapname, password_hash, dob, gender, native_name, activity_status, is_private, bio, verified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(u.first, u.last, `${u.snap}@example.com`, `90000000${String(i).padStart(2, '0')}`, u.snap, hash, u.dob, u.gender, u.native, u.status, ageOn(u.dob) < 18 ? 1 : 0, u.bio);
    ids.set(u.snap, Number(lastInsertRowid));
  });

  for (const [a, b] of follows) db.prepare('INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)').run(ids.get(a)!, ids.get(b)!);

  for (const p of posts) {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO posts (author_id, kind, body, title, media_url, view_count) VALUES (?, ?, ?, ?, ?, ?)')
      .run(ids.get(p.by)!, p.kind, p.body, p.title ?? null, p.media ?? null, Math.floor(Math.random() * 500));
    for (const tag of extractHashtags(`${p.title ?? ''} ${p.body}`)) {
      db.prepare('INSERT INTO post_hashtags (post_id, tag) VALUES (?, ?)').run(lastInsertRowid, tag);
    }
    for (const [snap, id] of ids) {
      if (snap !== p.by && Math.random() > 0.4) {
        db.prepare('INSERT INTO post_reactions (post_id, user_id, value) VALUES (?, ?, 1)').run(lastInsertRowid, id);
      }
    }
  }

  const { lastInsertRowid: debate } = db
    .prepare("INSERT INTO discussions (author_id, kind, topic, description) VALUES (?, 'debate', ?, ?)")
    .run(ids.get('ishaan_m')!, 'Should colleges ban phones in class?', 'Focus vs freedom. Pick a side.');
  const reply = db.prepare('INSERT INTO discussion_replies (discussion_id, author_id, stance, body) VALUES (?, ?, ?, ?)');
  reply.run(debate, ids.get('aarav.d')!, 'against', 'We use phones for notes and research. Ban distractions, not tools.');
  reply.run(debate, ids.get('saanvi.k')!, 'with', 'Honestly attention spans are cooked. One hour without Instagram is fine.');
  db.prepare("INSERT INTO discussions (author_id, kind, topic, description, category) VALUES (?, 'general', ?, ?, 'Region')")
    .run(ids.get('saanvi.k')!, 'Best monsoon treks near Pune?', 'Share your favourite treks for beginners 🌧️');
});

seedMedia(db);
console.log(`Seeded ${users.length} users. Log in as any snapname (e.g. aarav.d) with password "${SEED_PASSWORD}".`);
