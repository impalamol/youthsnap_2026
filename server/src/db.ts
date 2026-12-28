import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { watchReported } from './evidence.ts';
import { watchInvitations } from './invitations.ts';
import { watchFiles } from './old-files.ts';

const REPORTS_TABLE = `
CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL, -- a report stays when the reporter leaves
  target_type TEXT NOT NULL CHECK (target_type IN ('user', 'post', 'comment', 'discussion', 'discussion_reply', 'story', 'challenge', 'contest_entry', 'story_reply', 'message')),
  target_id   INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  author_id   INTEGER,                    -- who made what was reported
  evidence    TEXT,                       -- JSON, how it was at that moment, see evidence.ts
  gone        INTEGER NOT NULL DEFAULT 0  -- not 0: it was deleted, target_id may be something else now
);
`;

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id              INTEGER PRIMARY KEY,
  first_name      TEXT NOT NULL,
  last_name       TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  mobile          TEXT NOT NULL UNIQUE,
  snapname        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash   TEXT NOT NULL,
  dob             TEXT NOT NULL,
  nickname        TEXT,
  native_name     TEXT,            -- "Name in my language" (Devanagari, Gujarati, Bengali...)
  bio             TEXT,
  avatar_url      TEXT,
  activity_status TEXT NOT NULL DEFAULT 'available',
  verified        INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS otps (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  code_hash  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,     -- epoch ms
  attempts   INTEGER NOT NULL DEFAULT 0,
  used       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, followee_id)
);

-- Waiting for a private account to accept them.
CREATE TABLE IF NOT EXISTS follow_requests (
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (requester_id, target_id)
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id                     INTEGER PRIMARY KEY,
  author_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind                   TEXT NOT NULL CHECK (kind IN ('text', 'photo', 'video', 'link', 'dare')),
  body                   TEXT NOT NULL DEFAULT '',
  title                  TEXT,
  media_url              TEXT,
  link_url               TEXT,
  view_count             INTEGER NOT NULL DEFAULT 0,
  -- Post Controller switches
  allow_views            INTEGER NOT NULL DEFAULT 1,
  allow_dislike          INTEGER NOT NULL DEFAULT 0,
  allow_comments         INTEGER NOT NULL DEFAULT 1,
  allow_public_comments  INTEGER NOT NULL DEFAULT 1,
  allow_private_comments INTEGER NOT NULL DEFAULT 1,
  allow_share            INTEGER NOT NULL DEFAULT 1,
  allow_download         INTEGER NOT NULL DEFAULT 1,
  created_at             TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS posts_author ON posts(author_id, id DESC);

-- Photos of a photo post, in order. posts.media_url repeats the first one (used as the cover).
CREATE TABLE IF NOT EXISTS post_photos (
  post_id  INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  url      TEXT NOT NULL,
  aspect   REAL NOT NULL,          -- width / height
  PRIMARY KEY (post_id, position)
);

CREATE TABLE IF NOT EXISTS post_reactions (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value   INTEGER NOT NULL CHECK (value IN (-1, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS post_hashtags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag     TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (post_id, tag)
);
CREATE INDEX IF NOT EXISTS hashtags_tag ON post_hashtags(tag);

CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY,
  post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id  INTEGER REFERENCES comments(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  is_private INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id, id);

-- People whose posts someone doesn't want in their feeds. They still follow them, and nobody is told.
CREATE TABLE IF NOT EXISTS mutes (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, muted_id)
);

-- "Not interested"
CREATE TABLE IF NOT EXISTS hidden_posts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS reshares (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS reshares_post ON reshares(post_id);

CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS saved_posts (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id  INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'Save for later',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS discussions (
  id          INTEGER PRIMARY KEY,
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('general', 'debate')),
  topic       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category    TEXT NOT NULL DEFAULT 'Open Discussion',
  visibility  TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'followers')),
  ended_at    TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS discussion_invites (
  discussion_id INTEGER NOT NULL REFERENCES discussions(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (discussion_id, user_id)
);

-- "Last viewed": the posts each person looked at most recently. Only they can see it.
CREATE TABLE IF NOT EXISTS post_history (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id   INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  viewed_at INTEGER NOT NULL, -- epoch ms
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS post_history_recent ON post_history(user_id, viewed_at DESC);

-- How many reels each person watched per day (India time), so they can keep an eye on it. Only they can see it.
CREATE TABLE IF NOT EXISTS reels_seen (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  count   INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

-- FameBox: the active person shown to everyone each day (India time), with the video or photo in the frame.
CREATE TABLE IF NOT EXISTS famebox (
  day     TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  -- Their profile picture without its background, and the picture it was made of. See cutout.ts.
  cutout_url  TEXT,
  cutout_from TEXT
);

-- Miss / Mr. Nation and Miss / Mr. World, one week each. See contests.ts.
CREATE TABLE IF NOT EXISTS contests (
  id        INTEGER PRIMARY KEY,
  kind      TEXT NOT NULL CHECK (kind IN ('nation', 'world')),
  task      TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at   TEXT NOT NULL,
  closed    INTEGER NOT NULL DEFAULT 0, -- the winners are known
  prize     TEXT,
  sponsor   TEXT -- who gives the prize; always shown as sponsored
);
CREATE TABLE IF NOT EXISTS contest_entries (
  id         INTEGER PRIMARY KEY,
  contest_id INTEGER NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category   TEXT NOT NULL CHECK (category IN ('miss', 'mr')),
  declined   INTEGER NOT NULL DEFAULT 0, -- chosen, but didn't want to take part
  won        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (contest_id, author_id)
);
CREATE INDEX IF NOT EXISTS contest_entries_author ON contest_entries(author_id);
CREATE TABLE IF NOT EXISTS contest_photos (
  id       INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES contest_entries(id) ON DELETE CASCADE,
  url      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS contest_photos_entry ON contest_photos(entry_id);
CREATE TABLE IF NOT EXISTS contest_votes (
  contest_id INTEGER NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  category   TEXT NOT NULL,
  voter_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_id   INTEGER NOT NULL REFERENCES contest_entries(id) ON DELETE CASCADE,
  PRIMARY KEY (contest_id, category, voter_id)
);
CREATE INDEX IF NOT EXISTS contest_votes_entry ON contest_votes(entry_id);

-- Money people earn, in paise. Lines are only added, see wallet.ts. Kept for the books when an account is deleted.
CREATE TABLE IF NOT EXISTS wallet_entries (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('gift', 'reward', 'withdrawal', 'returned')),
  amount     INTEGER NOT NULL, -- minus for a withdrawal
  from_id    INTEGER REFERENCES users(id) ON DELETE SET NULL, -- who sent the gift, or which admin gave the reward
  note       TEXT,
  ref        TEXT NOT NULL UNIQUE, -- the event behind it, so nothing counts twice
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS wallet_entries_user ON wallet_entries(user_id, id DESC);
CREATE INDEX IF NOT EXISTS wallet_entries_from ON wallet_entries(from_id) WHERE from_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS withdrawals (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  amount     INTEGER NOT NULL,
  fee        INTEGER NOT NULL,
  gst        INTEGER NOT NULL, -- on the fee
  payout     INTEGER NOT NULL,
  destination TEXT NOT NULL, -- JSON: UPI ID or bank account; masked once settled
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'returned')),
  note       TEXT, -- the bank's reference, or why it was returned
  settled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  settled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- A withdrawal waiting for its code: the code counts for exactly this amount and account.
CREATE TABLE IF NOT EXISTS withdrawal_requests (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  amount      INTEGER NOT NULL,
  destination TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL, -- epoch ms
  attempts    INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS withdrawals_waiting ON withdrawals(user_id) WHERE status = 'pending'; -- one at a time

-- Who has seen each post, once per person. Used for trending, ViralFire and statistics.
CREATE TABLE IF NOT EXISTS post_viewers (
  post_id   INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (post_id, viewer_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS post_viewers_time ON post_viewers(viewed_at);

-- One result per ended period; post_id is null when nobody won, or when the winning post is gone.
CREATE TABLE IF NOT EXISTS awards (
  kind    TEXT NOT NULL,  -- day | week | month | year | viral
  period  TEXT NOT NULL,  -- its first day, e.g. 2026-12-28
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  score   INTEGER NOT NULL,
  PRIMARY KEY (kind, period)
);
CREATE INDEX IF NOT EXISTS awards_post ON awards(post_id) WHERE post_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS discussion_replies (
  id            INTEGER PRIMARY KEY,
  discussion_id INTEGER NOT NULL REFERENCES discussions(id) ON DELETE CASCADE,
  author_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stance        TEXT CHECK (stance IN ('with', 'against')),
  body          TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reply_votes (
  reply_id INTEGER NOT NULL REFERENCES discussion_replies(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (reply_id, user_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  entity_id  INTEGER,
  read       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, id DESC);

-- Telepathy (messaging). One row per 1-to-1 chat; pair_key = "<lower id>:<higher id>".
CREATE TABLE IF NOT EXISTS conversations (
  id              INTEGER PRIMARY KEY,
  pair_key        TEXT NOT NULL UNIQUE,
  last_message_at TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_id    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user ON conversation_members(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id              INTEGER PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body            TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages(conversation_id, id);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

-- SnapStory: photo / video stories that disappear after 24 hours.
-- Survey: a text post with format 'survey'. One vote per person.
CREATE TABLE IF NOT EXISTS surveys (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  ends_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS survey_options (
  id      INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  label   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS survey_options_post ON survey_options(post_id);
CREATE TABLE IF NOT EXISTS survey_votes (
  post_id   INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  option_id INTEGER NOT NULL REFERENCES survey_options(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS feedback (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message    TEXT NOT NULL,
  device     TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- What admins did, with a copy of what was removed. No foreign keys: it must outlive the content and the accounts.
CREATE TABLE IF NOT EXISTS moderation_log (
  id          INTEGER PRIMARY KEY,
  admin_id    INTEGER NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id   INTEGER NOT NULL,
  author_id   INTEGER,
  snapshot    TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stories (
  id             INTEGER PRIMARY KEY,
  author_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_url      TEXT NOT NULL,
  media_type     TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  caption        TEXT NOT NULL DEFAULT '',
  duration_ms    INTEGER NOT NULL,
  allow_likes    INTEGER NOT NULL DEFAULT 1,
  allow_comments INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at     TEXT NOT NULL DEFAULT (datetime('now', '+24 hours'))
);
CREATE INDEX IF NOT EXISTS stories_author ON stories(author_id, expires_at);

-- SnapMeeting and SnapLifeEvents. Times are epoch ms.
CREATE TABLE IF NOT EXISTS reminders (
  id        INTEGER PRIMARY KEY,
  owner_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind      TEXT NOT NULL CHECK (kind IN ('meeting', 'life_event')),
  title     TEXT NOT NULL,
  category  TEXT NOT NULL DEFAULT '',
  with_whom TEXT NOT NULL DEFAULT '',
  location  TEXT NOT NULL DEFAULT '',
  message   TEXT NOT NULL DEFAULT '',
  event_at  INTEGER NOT NULL,
  remind_at INTEGER NOT NULL,
  yearly    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS reminders_owner ON reminders(owner_id);

-- Everyone in a reminder, the owner included. next_at is NULL once they have been reminded.
CREATE TABLE IF NOT EXISTS reminder_people (
  reminder_id INTEGER NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  next_at     INTEGER,
  PRIMARY KEY (reminder_id, user_id)
);
CREATE INDEX IF NOT EXISTS reminder_people_due ON reminder_people(user_id, next_at);

-- Best Buddies: close friends. One row per pair; accepted = 0 while the request waits.
CREATE TABLE IF NOT EXISTS buddies (
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (requester_id, target_id)
);
CREATE INDEX IF NOT EXISTS buddies_target ON buddies(target_id);

-- People tagged in a post. A private tag is seen only by the author and the tagged person.
CREATE TABLE IF NOT EXISTS post_tags (
  post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_private INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS post_tags_user ON post_tags(user_id, post_id);

CREATE TABLE IF NOT EXISTS tag_groups (
  id       INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tag_group_members (
  group_id INTEGER NOT NULL REFERENCES tag_groups(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);

-- Story highlights: stories an author keeps on their profile after the 24 hours.
CREATE TABLE IF NOT EXISTS highlights (
  id         INTEGER PRIMARY KEY,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS highlight_stories (
  highlight_id INTEGER NOT NULL REFERENCES highlights(id) ON DELETE CASCADE,
  story_id     INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  PRIMARY KEY (highlight_id, story_id)
);
CREATE INDEX IF NOT EXISTS highlight_stories_story ON highlight_stories(story_id);

CREATE TABLE IF NOT EXISTS story_views (
  story_id   INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  viewer_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (story_id, viewer_id)
);

CREATE TABLE IF NOT EXISTS story_likes (
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (story_id, user_id)
);

CREATE TABLE IF NOT EXISTS story_comments (
  id         INTEGER PRIMARY KEY,
  story_id   INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- #ShowTheWorld challenges. Entries are ordinary posts with posts.challenge_id set.
CREATE TABLE IF NOT EXISTS challenges (
  id          INTEGER PRIMARY KEY,
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_official INTEGER NOT NULL DEFAULT 0,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  hashtags    TEXT NOT NULL,       -- space separated, without #
  type        TEXT NOT NULL CHECK (type IN ('video', 'photo', 'any')),
  age_group   TEXT NOT NULL DEFAULT 'all' CHECK (age_group IN ('all', '13-17', '18-25', '26+')),
  audience    TEXT NOT NULL DEFAULT 'public' CHECK (audience IN ('public', 'followers', 'selected')),
  media_url   TEXT,                -- optional intro video or photo
  media_type  TEXT CHECK (media_type IN ('image', 'video')),
  ends_at     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS challenge_invites (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (challenge_id, user_id)
);

${REPORTS_TABLE}
`;

export type DB = DatabaseSync;

export function openDb(file: string): DB {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 10000'); // the background jobs write too
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

const VALENTINE_WEEK: [day: string, emoji: string, title: string, message: string, adultsOnly: 0 | 1][] = [
  ['02-07', '🌹', 'Happy Rose Day', 'A rose for a friend, a parent or someone special. Who gets yours today?', 0],
  ['02-08', '💌', 'Happy Propose Day', 'Say what you feel, and respect the answer.', 1],
  ['02-09', '🍫', 'Happy Chocolate Day', 'Share a chocolate and a smile today.', 0],
  ['02-10', '🧸', 'Happy Teddy Day', 'A big soft hug from all of us at YouthSnap.', 0],
  ['02-11', '🤝', 'Happy Promise Day', 'Make one promise today that you will keep all year.', 0],
  ['02-12', '🤗', 'Happy Hug Day', 'Sometimes a hug says more than words.', 0],
  ['02-13', '😘', 'Happy Kiss Day', 'Send some love to the person who matters most to you.', 1],
  ['02-14', '❤️', 'Happy Valentine’s Day', 'Love your friends, your family and yourself.', 0],
];

/** Column additions for databases created by an earlier version of the schema. */
function migrate(db: DB) {
  // Numbers saved before they all got a country code. OR IGNORE: a number that is there twice stays as it is.
  db.exec("UPDATE OR IGNORE users SET mobile = '+91' || mobile WHERE length(mobile) = 10 AND mobile GLOB '[6-9][0-9]*'");
  const hasColumn = (table: string, column: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  if (!hasColumn('posts', 'duration_ms')) db.exec('ALTER TABLE posts ADD COLUMN duration_ms INTEGER');
  if (!hasColumn('posts', 'media_aspect')) {
    db.exec('ALTER TABLE posts ADD COLUMN media_aspect REAL'); // width / height of a video
    db.exec("UPDATE posts SET media_aspect = 1.778 WHERE media_url LIKE 'https://test-videos.co.uk/%'"); // the demo videos
  }
  if (!hasColumn('posts', 'format')) db.exec('ALTER TABLE posts ADD COLUMN format TEXT');
  if (!hasColumn('posts', 'challenge_id')) {
    db.exec('ALTER TABLE posts ADD COLUMN challenge_id INTEGER REFERENCES challenges(id) ON DELETE SET NULL');
  }
  for (const column of ['edited_at', 'pinned_at', 'archived_at']) {
    if (!hasColumn('posts', column)) db.exec(`ALTER TABLE posts ADD COLUMN ${column} TEXT`);
  }
  // Professional accounts: JSON, see professionalSchema in routes/users.ts. Null for a personal account.
  if (!hasColumn('users', 'professional')) db.exec('ALTER TABLE users ADD COLUMN professional TEXT');
  // The first version of the contests, where people joined by themselves.
  if (hasColumn('contest_entries', 'complete')) {
    db.exec(`DROP INDEX IF EXISTS contest_entries_shown;
      ALTER TABLE contest_entries DROP COLUMN complete;
      ALTER TABLE contest_entries ADD COLUMN declined INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE contest_photos DROP COLUMN is_task;
      ALTER TABLE contests ADD COLUMN prize TEXT;
      ALTER TABLE contests ADD COLUMN sponsor TEXT;`);
  }
  for (const column of ['cutout_url', 'cutout_from']) {
    if (!hasColumn('famebox', column)) db.exec(`ALTER TABLE famebox ADD COLUMN ${column} TEXT`);
  }
  if (!hasColumn('users', 'star_rank')) db.exec('ALTER TABLE users ADD COLUMN star_rank INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS users_star ON users(star_rank) WHERE star_rank IS NOT NULL');
  if (!hasColumn('messages', 'kind')) {
    db.exec("ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'"); // text | photo | post | voice
    db.exec('ALTER TABLE messages ADD COLUMN media_url TEXT');
    db.exec('ALTER TABLE messages ADD COLUMN post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL');
  }
  if (!hasColumn('messages', 'duration_ms')) db.exec('ALTER TABLE messages ADD COLUMN duration_ms INTEGER'); // voice messages
  if (!hasColumn('messages', 'reply_to')) db.exec('ALTER TABLE messages ADD COLUMN reply_to INTEGER REFERENCES messages(id) ON DELETE SET NULL');
  // Text and stickers placed on the story: a JSON list, see overlaySchema in routes/stories.ts.
  if (!hasColumn('stories', 'overlays')) db.exec("ALTER TABLE stories ADD COLUMN overlays TEXT NOT NULL DEFAULT '[]'");
  // Words the author doesn't want in comments on their posts (JSON list), and the comments they hide.
  if (!hasColumn('users', 'hidden_words')) db.exec("ALTER TABLE users ADD COLUMN hidden_words TEXT NOT NULL DEFAULT '[]'");
  if (!hasColumn('comments', 'hidden')) db.exec('ALTER TABLE comments ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
  if (!hasColumn('discussions', 'age_group')) {
    db.exec("ALTER TABLE discussions ADD COLUMN age_group TEXT NOT NULL DEFAULT 'all'");
    db.exec("ALTER TABLE discussions ADD COLUMN category_detail TEXT NOT NULL DEFAULT ''"); // e.g. the region's name
  }
  // everyone | following (people they follow) | nobody
  if (!hasColumn('users', 'tag_permission')) db.exec("ALTER TABLE users ADD COLUMN tag_permission TEXT NOT NULL DEFAULT 'everyone'");
  if (!hasColumn('sessions', 'last_used_at')) {
    db.exec('ALTER TABLE sessions ADD COLUMN last_used_at INTEGER NOT NULL DEFAULT 0'); // epoch ms
    db.prepare('UPDATE sessions SET last_used_at = ?').run(Date.now());
  }
  if (!hasColumn('users', 'cover_urls')) db.exec("ALTER TABLE users ADD COLUMN cover_urls TEXT NOT NULL DEFAULT '[]'"); // up to 4 photos
  // Groups of notifications the person turned off (JSON list), see NOTIFICATION_GROUPS in lib.ts.
  if (!hasColumn('users', 'muted')) db.exec("ALTER TABLE users ADD COLUMN muted TEXT NOT NULL DEFAULT '[]'");
  if (!hasColumn('users', 'nickname_asked')) db.exec('ALTER TABLE users ADD COLUMN nickname_asked INTEGER NOT NULL DEFAULT 0');
  // female | male | null (not given): the colour of the follow hearts.
  if (!hasColumn('users', 'gender')) db.exec('ALTER TABLE users ADD COLUMN gender TEXT');
  // Wishes on special days. Starts with Valentine Week; admins change and add days in the app.
  if (!hasColumn('special_days', 'id')) {
    db.exec(`CREATE TABLE special_days (
      id          INTEGER PRIMARY KEY,
      day         TEXT NOT NULL UNIQUE, -- MM-DD, every year
      emoji       TEXT NOT NULL,
      title       TEXT NOT NULL,
      message     TEXT NOT NULL,
      banner_url  TEXT,
      adults_only INTEGER NOT NULL DEFAULT 0,
      active      INTEGER NOT NULL DEFAULT 1
    )`);
    const add = db.prepare('INSERT INTO special_days (day, emoji, title, message, adults_only) VALUES (?, ?, ?, ?, ?)');
    for (const d of VALENTINE_WEEK) add.run(...d);
  }
  if (!hasColumn('users', 'mood')) {
    db.exec('ALTER TABLE users ADD COLUMN mood TEXT');
    db.exec('ALTER TABLE users ADD COLUMN mood_at INTEGER'); // epoch ms
  }
  if (!hasColumn('users', 'greeted_on')) db.exec('ALTER TABLE users ADD COLUMN greeted_on TEXT'); // last day whose wish was closed
  // Set by moderation. No login until then; 9999-12-31 means for good.
  if (!hasColumn('users', 'suspended_until')) db.exec('ALTER TABLE users ADD COLUMN suspended_until TEXT');
  // The admin who is paying a withdrawal right now, so two don't send the money.
  if (!hasColumn('withdrawals', 'claimed_by')) {
    db.exec('ALTER TABLE withdrawals ADD COLUMN claimed_by INTEGER REFERENCES users(id) ON DELETE SET NULL');
    db.exec('ALTER TABLE withdrawals ADD COLUMN claimed_at INTEGER'); // epoch ms
  }
  // SnapForU topic, see topics.ts.
  if (!hasColumn('posts', 'topic')) db.exec('ALTER TABLE posts ADD COLUMN topic TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS posts_topic ON posts(topic, id) WHERE topic IS NOT NULL');
  if (!hasColumn('posts', 'link_title')) {
    db.exec('ALTER TABLE posts ADD COLUMN link_title TEXT');
    db.exec('ALTER TABLE posts ADD COLUMN link_description TEXT');
  }
  // Followers of a person: profiles, the dashboard and private accounts look this up all the time.
  db.exec('CREATE INDEX IF NOT EXISTS follows_followee ON follows(followee_id, created_at)');
  db.exec('CREATE INDEX IF NOT EXISTS follow_requests_target ON follow_requests(target_id)');
  // What one person did: FameBox and SnapStars count it, and deleting an account looks all of it up.
  db.exec('CREATE INDEX IF NOT EXISTS comments_author ON comments(author_id, created_at)');
  db.exec('CREATE INDEX IF NOT EXISTS reactions_user ON post_reactions(user_id, created_at)');
  db.exec('CREATE INDEX IF NOT EXISTS viewers_person ON post_viewers(viewer_id)');
  db.exec('CREATE INDEX IF NOT EXISTS messages_sender ON messages(sender_id)');
  db.exec('CREATE INDEX IF NOT EXISTS notifications_actor ON notifications(actor_id)');
  db.exec('CREATE INDEX IF NOT EXISTS comments_parent ON comments(parent_id) WHERE parent_id IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS survey_votes_option ON survey_votes(option_id)');
  db.exec('CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id, blocker_id)');
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  // Made by the app once per post, so sending again after a lost answer doesn't post twice.
  if (!hasColumn('posts', 'client_key')) db.exec('ALTER TABLE posts ADD COLUMN client_key TEXT');
  // What was sent with that key, to tell a repeated post from a changed one.
  if (!hasColumn('posts', 'client_hash')) db.exec('ALTER TABLE posts ADD COLUMN client_hash TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS posts_client_key ON posts(author_id, client_key) WHERE client_key IS NOT NULL');
  // The same for stories and messages. The app takes a new key when anything in them changes.
  for (const [table, author] of [['stories', 'author_id'], ['messages', 'sender_id']]) {
    if (!hasColumn(table, 'client_key')) db.exec(`ALTER TABLE ${table} ADD COLUMN client_key TEXT`);
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_client_key ON ${table}(${author}, client_key) WHERE client_key IS NOT NULL`);
  }
  // An answer to a private comment is as private as the comment.
  db.exec('UPDATE comments SET is_private = 1 WHERE is_private = 0 AND parent_id IN (SELECT id FROM comments WHERE is_private = 1)');
  // Posts of a day, week or month, for the awards and for who was active lately.
  db.exec('CREATE INDEX IF NOT EXISTS posts_time ON posts(created_at, author_id)');
  db.exec('CREATE INDEX IF NOT EXISTS messages_post ON messages(post_id) WHERE post_id IS NOT NULL');
  if (!hasColumn('users', 'is_admin')) db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
  if (!hasColumn('users', 'is_private')) {
    db.exec('ALTER TABLE users ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0');
    // Teen accounts are private by default, including ones created before the setting existed.
    db.exec("UPDATE users SET is_private = 1 WHERE dob > date('now', '-18 years')");
  }
  db.exec('CREATE INDEX IF NOT EXISTS posts_challenge ON posts(challenge_id) WHERE challenge_id IS NOT NULL');

  // SQLite can't alter a CHECK constraint, so rebuild `reports` when it predates the newer target types.
  const reports = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'reports'").get() as { sql: string };
  if (!reports.sql.includes('evidence')) {
    tx(db, () => {
      db.exec('ALTER TABLE reports RENAME TO reports_old');
      db.exec(REPORTS_TABLE);
      db.exec('INSERT INTO reports (id, reporter_id, target_type, target_id, reason, status, created_at) SELECT id, reporter_id, target_type, target_id, reason, status, created_at FROM reports_old');
      db.exec('DROP TABLE reports_old');
    });
  }
  // After the table is rebuilt, or the index would be lost with the old one.
  db.exec('CREATE INDEX IF NOT EXISTS reports_target ON reports(target_type, target_id, status)');
  watchFiles(db);
  watchReported(db);
  watchInvitations(db);
  db.exec('CREATE INDEX IF NOT EXISTS users_suspended ON users(suspended_until) WHERE suspended_until IS NOT NULL');
}

/** Runs fn inside a transaction, rolling back if it throws. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE'); // or a write by the background jobs in between would make this one fail
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
