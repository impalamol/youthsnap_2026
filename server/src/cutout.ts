import { randomBytes } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InferenceSession } from 'onnxruntime-node';
import type { DB } from './db.ts';
import { UPLOAD_PATH } from './lib.ts';

/**
 * Cuts the person out of a photo with MODNet (Apache 2.0, see models/README.md), on this server: the photo is not
 * sent anywhere. Without the model file everything works as before, only with the normal photo.
 */
const MODEL = fileURLToPath(new URL('../models/modnet.onnx', import.meta.url));
/** Longest side of the finished picture. */
const SIZE = 1200;
/** The model looks at the photo with this shortest side, in steps of 32. */
const LOOK = 512;

let session: Promise<InferenceSession> | null = null;
const model = () =>
  (session ??= import('onnxruntime-node').then((ort) =>
    // Two threads, so answering people stays quick meanwhile.
    ort.InferenceSession.create(MODEL, { intraOpNumThreads: 2, interOpNumThreads: 1 }),
  ));

/** How sure each point of the photo is part of a person, 0 to 255. */
async function findPerson(photo: Buffer, width: number, height: number) {
  const { default: sharp } = await import('sharp');
  const { Tensor } = await import('onnxruntime-node');
  const scale = LOOK / Math.min(width, height);
  const [w, h] = [width, height].map((v) => Math.min(1024, Math.max(32, Math.round((v * scale) / 32) * 32)));
  const rgb = await sharp(photo).resize(w, h, { fit: 'fill' }).raw().toBuffer();
  const input = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) input[c * w * h + i] = rgb[i * 3 + c] / 127.5 - 1;
  const net = await model();
  const out = (await net.run({ [net.inputNames[0]]: new Tensor('float32', input, [1, 3, h, w]) }))[net.outputNames[0]].data as Float32Array;
  return { w, h, alpha: Buffer.from(Uint8Array.from(out, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255))) };
}

/**
 * Whether the found shape looks like one clear person: large enough, not everything, few doubtful places, reaching the
 * lower edge (the card hides it there), and in one piece. Loose pieces smaller than that are removed from `alpha`.
 */
export function keepPerson(alpha: Uint8Array, w: number, h: number) {
  let inside = 0;
  let doubtful = 0;
  for (const a of alpha) {
    if (a > 230) inside++;
    else if (a > 25) doubtful++;
  }
  const share = inside / alpha.length;
  if (share < 0.12 || share > 0.92 || doubtful > inside * 0.3) return false;

  // Each piece gets a number. Hair is thin, so everything that is at least a little visible belongs to its piece.
  const piece = new Int32Array(alpha.length);
  const sizes = [0];
  const todo: number[] = [];
  for (let start = 0; start < alpha.length; start++) {
    if (piece[start] || alpha[start] <= 25) continue;
    const n = sizes.length;
    let size = 0;
    piece[start] = n;
    todo.push(start);
    while (todo.length) {
      const at = todo.pop()!;
      if (alpha[at] > 230) size++;
      const x = at % w;
      for (const next of [x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) {
        if (next < 0 || next >= alpha.length || piece[next] || alpha[next] <= 25) continue;
        piece[next] = n;
        todo.push(next);
      }
    }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  if (sizes[main] < inside * 0.93) return false;
  let atBottom = 0;
  for (let x = 0; x < w; x++) if (piece[(h - 1) * w + x] === main && alpha[(h - 1) * w + x] > 230) atBottom++;
  if (atBottom < w * 0.2) return false;
  for (let i = 0; i < alpha.length; i++) if (piece[i] !== main) alpha[i] = 0;
  return true;
}

/** The person of a photo on a transparent background, or null when there is no clear one. */
export async function cutOut(path: string) {
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(path).rotate().resize(SIZE, SIZE, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).toColourspace('srgb').png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
  const { w, h, alpha } = await findPerson(data, info.width, info.height);
  if (!keepPerson(alpha, w, h)) return null;
  const mask = await sharp(alpha, { raw: { width: w, height: h, channels: 1 } }).resize(info.width, info.height, { fit: 'fill', kernel: 'cubic' }).extractChannel(0).raw().toBuffer();
  const cut = await sharp(data).joinChannel(mask, { raw: { width: info.width, height: info.height, channels: 1 } }).png({ compressionLevel: 1 }).toBuffer();
  // Without the empty space around the person.
  return sharp(cut).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 12 }).webp({ quality: 88, alphaQuality: 92 }).toBuffer();
}

let busy = false;

/**
 * Cuts out the profile pictures of the people in FameBox, each one once. `cutout_from` says which picture it was made
 * of: after a new or removed profile picture the old cutout is no longer shown, and its file is deleted here.
 */
export async function makeCutouts(db: DB, uploadDir: string, cut = cutOut) {
  if (busy || (cut === cutOut && !existsSync(MODEL))) return;
  busy = true;
  try {
    const rows = db
      .prepare(
        `SELECT b.day, b.cutout_url old, u.avatar_url photo FROM famebox b JOIN users u ON u.id = b.user_id
         WHERE b.day IN (SELECT day FROM famebox ORDER BY day DESC LIMIT 8) AND b.cutout_from IS NOT u.avatar_url`,
      )
      .all() as { day: string; old: string | null; photo: string | null }[];
    for (const { day, old, photo } of rows) {
      let url: string | null = null;
      const file = photo && UPLOAD_PATH.test(photo) ? join(uploadDir, basename(photo)) : null;
      if (file && existsSync(file)) {
        try {
          const picture = await cut(file);
          if (picture) await writeFile(join(uploadDir, basename((url = `/uploads/${randomBytes(12).toString('hex')}.webp`))), picture);
        } catch (e) {
          // A damaged picture: shown as it is.
          console.error('Could not cut out a picture:', e);
          url = null;
        }
      }
      // The account may be gone or have another picture by now.
      const { changes } = db.prepare('UPDATE famebox SET cutout_url = ?1, cutout_from = ?2 WHERE day = ?3 AND (SELECT avatar_url FROM users WHERE id = user_id) IS ?2').run(url, photo, day);
      const unused = changes ? old : url;
      if (unused) rmSync(join(uploadDir, basename(unused)), { force: true });
    }
  } finally {
    busy = false;
  }
}
