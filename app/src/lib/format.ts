/** Activity Status options from the spec, with the emoji shown beside the user's name. */
export const ACTIVITY_STATUSES: Record<string, { label: string; emoji: string }> = {
  available: { label: 'Available', emoji: '🟢' },
  dont_disturb: { label: "Don't Disturb", emoji: '⛔' },
  sleeping: { label: 'Sleeping', emoji: '😴' },
  walking: { label: 'Walking', emoji: '🚶' },
  eating: { label: 'Eating', emoji: '🍛' },
  at_college: { label: 'At College', emoji: '🎓' },
  at_office: { label: 'At Office', emoji: '💼' },
  car_driving: { label: 'Driving', emoji: '🚗' },
  bike: { label: 'On a Bike', emoji: '🏍️' },
  sick: { label: 'Sick', emoji: '🤒' },
  dance: { label: 'Dancing', emoji: '💃' },
  at_movie: { label: 'At a Movie', emoji: '🎬' },
  travelling: { label: 'Travelling', emoji: '✈️' },
};

/** Shown on the profile for 24 hours. */
export const MOODS: Record<string, { label: string; emoji: string }> = {
  happy: { label: 'Happy', emoji: '😊' },
  loved: { label: 'Loved', emoji: '🥰' },
  excited: { label: 'Excited', emoji: '🤩' },
  chill: { label: 'Chill', emoji: '😎' },
  motivated: { label: 'Motivated', emoji: '💪' },
  grateful: { label: 'Grateful', emoji: '🙏' },
  missing: { label: 'Missing someone', emoji: '💭' },
  bored: { label: 'Bored', emoji: '🥱' },
  tired: { label: 'Tired', emoji: '😮‍💨' },
  stressed: { label: 'Stressed', emoji: '😵‍💫' },
  sad: { label: 'Sad', emoji: '😢' },
  angry: { label: 'Angry', emoji: '😠' },
};

/** The same limit as on the server. Short, so a profile's posts stay in sight. */
export const BIO_MAX = 150;

export const activity = (key: string) => ACTIVITY_STATUSES[key] ?? ACTIVITY_STATUSES.available;

/** SQLite datetime('now') is UTC without a zone marker. */
export function parseServerDate(value: string): Date {
  return new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
}

export function timeAgo(value: string): string {
  const seconds = Math.max(0, (Date.now() - parseServerDate(value).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const units: [number, string][] = [
    [60 * 60 * 24 * 365, 'y'],
    [60 * 60 * 24 * 7, 'w'],
    [60 * 60 * 24, 'd'],
    [60 * 60, 'h'],
    [60, 'm'],
  ];
  for (const [size, label] of units) if (seconds >= size) return `${Math.floor(seconds / size)}${label}`;
  return 'just now';
}

export function timeLeft(value: string): string {
  const minutes = Math.max(0, (parseServerDate(value).getTime() - Date.now()) / 60_000);
  if (minutes >= 2880) return `${Math.round(minutes / 1440)} days left`;
  if (minutes >= 120) return `${Math.round(minutes / 60)} hours left`;
  return minutes >= 1 ? `${Math.floor(minutes)} min left` : 'Ending now';
}

/** 1234 → 1.2K, 1500000 → 1.5M (Indian users also understand K/M on social apps). */
export function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

/** Paise to rupees, the Indian way: 12345678 → ₹1,23,456.78 */
export function rupees(paise: number): string {
  const [whole, cents] = (Math.abs(paise) / 100).toFixed(2).split('.');
  const grouped = whole.length > 3 ? `${whole.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',')},${whole.slice(-3)}` : whole;
  return `${paise < 0 ? '−' : ''}₹${grouped}.${cents}`;
}

/** Shown name: nickname wins (spec: "this nickname is always shown on SnapWall"), else full name. */
export const displayName = (a: { nickname: string | null; name: string }) => a.nickname || a.name;

/** Splits text into plain runs, #hashtags and @mentions (any script) for rendering links. */
export function tokenize(text: string): { type: 'text' | 'tag' | 'mention'; value: string }[] {
  const parts: { type: 'text' | 'tag' | 'mention'; value: string }[] = [];
  const re = /([#@])([\p{L}\p{M}\p{N}_.]+)/gu;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const value = m[2].replace(/\.+$/, ''); // don't swallow sentence-ending dots
    if (m.index > last) parts.push({ type: 'text', value: text.slice(last, m.index) });
    parts.push({ type: m[1] === '#' ? 'tag' : 'mention', value });
    last = m.index + 1 + value.length;
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
  return parts;
}

export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  const labels = ['Too weak', 'Weak', 'Okay', 'Strong', 'Very strong'];
  return { score: score as 0 | 1 | 2 | 3 | 4, label: labels[score] };
}

export type AgeGroup = '13-17' | '18-25' | '26+';

/** The viewer's own age group, from their "YYYY-MM-DD" birth date. The server has the final say. */
export function ageGroupOf(dob: string): AgeGroup {
  const [y, m, d] = dob.split('-').map(Number);
  const now = new Date();
  const hadBirthday = now.getMonth() + 1 > m || (now.getMonth() + 1 === m && now.getDate() >= d);
  const age = now.getFullYear() - y - (hadBirthday ? 0 : 1);
  return age < 18 ? '13-17' : age <= 25 ? '18-25' : '26+';
}
