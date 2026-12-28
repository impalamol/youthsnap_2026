/**
 * For the start, when nobody is an admin yet:
 *   npm run admin -- snapname   makes somebody part of YouthSnap's own team
 *   npm run admin -- --invite   makes an invitation for the first person
 */
import { resolve } from 'node:path';
import { openDb } from './db.ts';
import { createInvitation, shown } from './invitations.ts';

const word = process.argv[2]?.trim().replace(/^@/, '');
if (!word) throw new Error('Write a SnapName: npm run admin -- snapname');
const db = openDb(resolve(process.env.DB_FILE ?? 'data/youthsnap.db'));
if (word === '--invite') {
  console.log(`Invitation code: ${shown(createInvitation(db, 'YouthSnap team', null).code)} (7 days, for one person)`);
} else {
  const { changes } = db.prepare('UPDATE users SET is_admin = 1 WHERE snapname = ? AND verified = 1').run(word.toLowerCase());
  console.log(changes ? `@${word} is an admin now.` : `Nobody has the SnapName ${word}.`);
}
