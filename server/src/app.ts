import { mkdirSync } from 'node:fs';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import type { DB } from './db.ts';
import { HttpError, authenticate, consoleOtpSender, type OtpSender } from './lib.ts';
import { authRoutes } from './routes/auth.ts';
import { postRoutes, searchRoutes } from './routes/posts.ts';
import { discussionRoutes, notificationRoutes, reportRoutes, uploadRoutes } from './routes/social.ts';
import { userRoutes } from './routes/users.ts';

export interface AppOptions {
  uploadDir: string;
  exposeDevOtp?: boolean;
  sendOtp?: OtpSender;
}

export function createApp(db: DB, opts: AppOptions) {
  mkdirSync(opts.uploadDir, { recursive: true });
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  app.use('/uploads', express.static(opts.uploadDir, { maxAge: '7d' }));
  app.use(authenticate(db));

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/auth', authRoutes(db, { sendOtp: opts.sendOtp ?? consoleOtpSender, exposeDevOtp: !!opts.exposeDevOtp }));
  app.use('/users', userRoutes(db));
  app.use('/posts', postRoutes(db));
  app.use('/search', searchRoutes(db));
  app.use('/discussions', discussionRoutes(db));
  app.use('/notifications', notificationRoutes(db));
  app.use('/reports', reportRoutes(db));
  app.use('/uploads', uploadRoutes(opts.uploadDir));

  app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input.', issues: err.issues });
    } else if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON.' });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong.' });
    }
  });
  return app;
}
