import { mkdirSync } from 'node:fs';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import type { DB } from './db.ts';
import { HttpError, authenticate, consoleOtpSender, type OtpSender } from './lib.ts';
import { fetchLinkPreview, type LinkPreviewer } from './link-preview.ts';
import { writeLimits } from './limits.ts';
import { evidenceDir } from './evidence.ts';
import { ownFilesOnly } from './old-files.ts';
import { invitationAdminRoutes } from './invitations.ts';
import type { SendMail } from './mail.ts';
import { mediaLinks } from './media-links.ts';
import { smallPhotos } from './small-photos.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { buddyRoutes } from './routes/buddies.ts';
import { challengeRoutes } from './routes/challenges.ts';
import { snapstarRoutes } from './routes/snapstars.ts';
import { contestRoutes } from './routes/contests.ts';
import { fameboxRoutes } from './routes/famebox.ts';
import { dayRoutes } from './routes/days.ts';
import { insightRoutes } from './routes/insights.ts';
import { messageRoutes } from './routes/messages.ts';
import { postRoutes, searchRoutes } from './routes/posts.ts';
import { storyRoutes } from './routes/stories.ts';
import { discussionRoutes, notificationRoutes, feedbackRoutes, reportRoutes, uploadRoutes } from './routes/social.ts';
import { reminderRoutes } from './routes/reminders.ts';
import { tagRoutes } from './routes/tags.ts';
import { walletAdminRoutes, walletRoutes } from './routes/wallet.ts';
import { userRoutes } from './routes/users.ts';

export interface AppOptions {
  uploadDir: string;
  exposeDevOtp?: boolean;
  sendOtp?: OtpSender;
  /** For invitations. Without it they are only copied or shared. */
  sendMail?: SendMail | null;
  previewLink?: LinkPreviewer;
  /** Photos and videos only open with a signed link, see media-links.ts. Always on for a real server. */
  signMedia?: boolean;
  /** Number of reverse proxies in front of the API, so limits see the caller's real address. */
  trustProxy?: number;
  /** The first test: invited adults only, no withdrawals, no prizes. */
  beta?: boolean;
}

export function createApp(db: DB, opts: AppOptions) {
  mkdirSync(opts.uploadDir, { recursive: true });
  const app = express();
  app.disable('x-powered-by');
  if (opts.trustProxy) app.set('trust proxy', opts.trustProxy);
  app.use((_req, res, next) => {
    // The API serves data and media, never pages: nothing it sends may run as a page or be guessed to be one.
    res.set({
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
      'referrer-policy': 'no-referrer',
      'strict-transport-security': 'max-age=31536000', // browsers ignore it over http
    });
    next();
  });
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  if (opts.signMedia) {
    const links = mediaLinks(db);
    app.set('json replacer', links.replacer);
    app.use(links.incoming);
    app.use('/uploads', links.guard);
    // What was reported. Only admins are given links to it.
    app.use('/evidence', links.guard, express.static(evidenceDir(opts.uploadDir), { cacheControl: false }));
  }
  app.use('/uploads', smallPhotos(opts.uploadDir));
  app.use('/uploads', express.static(opts.uploadDir, { maxAge: '7d' }));
  app.get('/uploads/:name', (_req, res) => void res.status(404).json({ error: 'Not found.' }));
  app.use(authenticate(db));
  app.use(writeLimits());
  app.use(ownFilesOnly(db));

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/auth', authRoutes(db, { sendOtp: opts.sendOtp ?? consoleOtpSender, exposeDevOtp: !!opts.exposeDevOtp, beta: !!opts.beta }));
  app.use('/users', userRoutes(db, opts.uploadDir));
  app.use('/posts', postRoutes(db, opts.previewLink ?? fetchLinkPreview));
  app.use('/search', searchRoutes(db));
  app.use('/discussions', discussionRoutes(db));
  app.use('/notifications', notificationRoutes(db));
  app.use('/messages', messageRoutes(db));
  app.use('/stories', storyRoutes(db));
  app.use('/challenges', challengeRoutes(db));
  app.use('/buddies', buddyRoutes(db));
  app.use('/reminders', reminderRoutes(db));
  app.use('/tags', tagRoutes(db));
  app.use('/insights', insightRoutes(db));
  app.use('/days', dayRoutes(db));
  app.use('/famebox', fameboxRoutes(db));
  app.use('/contests', contestRoutes(db, !!opts.beta));
  app.use('/snapstars', snapstarRoutes(db));
  app.use('/wallet', walletRoutes(db, { sendOtp: opts.sendOtp ?? consoleOtpSender, exposeDevOtp: !!opts.exposeDevOtp, beta: !!opts.beta }));
  app.use('/admin/wallet', walletAdminRoutes(db, !!opts.beta));
  app.use('/admin/invitations', invitationAdminRoutes(db, opts.sendMail ?? null));
  app.use('/admin', adminRoutes(db, opts.uploadDir, !!opts.beta));
  app.use('/reports', reportRoutes(db, opts.uploadDir));
  app.use('/feedback', feedbackRoutes(db));
  app.use('/uploads', uploadRoutes(db, opts.uploadDir));

  app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input.', issues: err.issues });
    } else if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else if (err instanceof MulterError) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'That file is too large. The limit is 100 MB.' : 'Upload failed.' });
    } else if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON.' });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong.' });
    }
  });
  return app;
}
