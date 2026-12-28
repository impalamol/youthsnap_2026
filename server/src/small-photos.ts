import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';

/** Widths the app may ask for: a tile in a grid, and a photo as wide as a phone. */
const WIDTHS = ['400', '640', '1080'];
const PHOTO = /^[A-Za-z0-9_-]+\.(jpe?g|png|webp)$/i;
const folderOf = (uploadDir: string) => `${uploadDir}-small`;
const exists = (path: string) => stat(path).then(() => true, () => false);

/**
 * /uploads/x.jpg?w=400 gives a small copy, made the first time it is asked for. A photo from a phone has 12 megapixels;
 * thirty of those in a grid are too much for a cheap phone and its data plan.
 */
export function smallPhotos(uploadDir: string) {
  const busy = new Map<string, Promise<void>>();
  // Two at a time, or a full feed of new photos would take the whole processor.
  let free = 2;
  const queue: (() => void)[] = [];
  const inTurn = async (job: () => Promise<void>) => {
    if (free) free--;
    else await new Promise<void>((go) => queue.push(go));
    try {
      await job();
    } finally {
      const next = queue.shift();
      if (next) next();
      else free++;
    }
  };
  const make = async (from: string, to: string, width: number) => {
    const { default: sharp } = await import('sharp');
    await mkdir(folderOf(uploadDir), { recursive: true });
    const part = `${to}.part`;
    await sharp(from, { limitInputPixels: 60_000_000 }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toFile(part);
    await rename(part, to);
  };
  return async (req: Request, res: Response, next: NextFunction) => {
    const [name, width] = [req.path.slice(1), String(req.query.w ?? '')];
    if (req.method !== 'GET' || !WIDTHS.includes(width) || !PHOTO.test(name)) return next();
    const [from, to] = [join(uploadDir, name), join(folderOf(uploadDir), `${width}-${name}.webp`)];
    try {
      // A photo that was deleted is gone in every size.
      if (!(await exists(from))) return next();
      if (!(await exists(to))) {
        if (!busy.has(to)) busy.set(to, inTurn(() => make(from, to, Number(width))).finally(() => busy.delete(to)));
        await busy.get(to);
      }
    } catch (err) {
      console.error('No small copy:', err);
      return next(); // the photo itself will do
    }
    res.type('webp').sendFile(basename(to), { root: folderOf(uploadDir), maxAge: '7d' });
  };
}

/** Throws away the small copies of photos that no longer exist. */
export async function cleanSmallPhotos(uploadDir: string) {
  for (const file of await readdir(folderOf(uploadDir)).catch(() => [])) {
    const path = join(folderOf(uploadDir), file);
    // Left behind when the server stopped in the middle.
    if (file.endsWith('.part') && Date.now() - (await stat(path)).mtimeMs > 60 * 60_000) await rm(path, { force: true });
    const name = /^\d+-(.+)\.webp$/.exec(file)?.[1];
    if (name && !(await exists(join(uploadDir, name)))) await rm(path, { force: true });
  }
}
