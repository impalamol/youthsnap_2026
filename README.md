# YouthSnap

*Share moments, share happiness.* A social network for Indian youth (13+), built India-first but open worldwide.

| Folder | What it is |
|---|---|
| `app/` | Mobile app — Expo (React Native + Expo Router, TypeScript). Runs on Android, iOS and web. |
| `server/` | API — Node 22 + Express 5 + SQLite (built-in `node:sqlite`), TypeScript via `tsx`. |

## Run it locally

Needs Node 22.13 or newer.

```bash
cd server
npm install
npm run seed   # demo users & posts — log in as aarav.d / youthsnap123
npm run dev    # API on http://localhost:4000
```

In a second terminal:

```bash
cd app
npm install
npm run web       # browser
npm run android   # Android emulator or the Expo Go app on your phone
```

On a real phone, point the app at your PC's LAN IP: create `app/.env` with
`EXPO_PUBLIC_API_URL=http://192.168.x.x:4000`.

In development the API returns OTP codes in its responses (and the app shows them), because no SMS/email
provider is connected yet. That switches off when `NODE_ENV=production`.

## Checks

```powershell
cd server; npm test; npm run typecheck
cd ..\app; npx tsc --noEmit; npx expo lint
```

## Phase 1 — built

- **Accounts:** sign-up (13+ only, date of birth checked on server), auto-suggested Snapnames, password
  strength meter, OTP verification, login by email / mobile / Snapname, Remember Me, forgot / reset password
  (3-minute codes, signs out other devices).
- **SnapTimer:** optional usage limit chosen at login; final-minute banner with Extend / Stop; auto-logout.
- **Profile:** photo, nickname, *name in my language* (any Indian script), bio, 13 activity statuses.
- **Posts:** text, photo, link and Dare (300 chars), titles up to 200 chars, hashtags in any script (max 30),
  @mentions, likes, optional dislikes, views, share, save to playlists.
- **Post Controller:** per-post switches for views, dislikes, comments, public/private comments, share, download.
- **Comments:** public and **private** comments (visible only to commenter, post author and the person replied to), replies.
- **SnapLine:** Following / Discover feeds, people suggestions every 15 posts, "Liked by @friend".
- **Discussions:** General and **Debate** (with = green, against = red), votes, followers-only, categories, end discussion.
- **Explore:** search people / hashtags / posts in any language, trending hashtags.
- **Safety:** block (both directions), report users and posts, notifications.

## Before launch (not done yet)

- Real SMS / email OTP provider (e.g. MSG91, AWS SES) — plug into `OtpSender` in `server/src/lib.ts`.
- Rate limiting on auth endpoints; Postgres instead of SQLite; S3 / R2 for uploads.
- Moderation dashboard for reports; IT Rules 2021 grievance officer and takedown workflow.
- DPDP Act 2023: verifiable parental consent for 13–17 year olds, no targeted ads or tracking for them.
  The API already flags minors (`isMinor`) so features can be restricted.
