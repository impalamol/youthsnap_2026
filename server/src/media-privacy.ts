import { open, readFile, writeFile, type FileHandle } from 'node:fs/promises';

/**
 * Phones write the place a photo or video was taken into the file, along with the device and the time.
 * This removes all of that from an upload, so nobody can look up where someone lives from a picture.
 * Goes by what the file contains, not by the type the sender claims. Throws when a photo is damaged.
 */
export async function removeHiddenDetails(path: string) {
  const file = await open(path, 'r+');
  let head: Buffer;
  try {
    head = await readAt(file, 0, 12);
    if (head.toString('latin1', 4, 8) === 'ftyp') return await cleanMp4(file);
  } finally {
    await file.close();
  }
  const clean =
    head[0] === 0xff && head[1] === 0xd8
      ? cleanJpeg
      : head.toString('latin1', 1, 4) === 'PNG'
        ? cleanPng
        : head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP'
          ? cleanWebp
          : null;
  if (clean) await writeFile(path, clean(await readFile(path)));
}

async function readAt(file: FileHandle, position: number, length: number) {
  const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, position);
  return buffer.subarray(0, bytesRead);
}

const damaged = () => new Error('The photo is damaged.');

/** Keeps the picture, its colour profile and which way up it goes. Everything after its end goes too: phones hide a clip there. */
export function cleanJpeg(data: Buffer) {
  const keep: Buffer[] = [];
  let orientation = 1;
  let at = 2;
  for (;;) {
    while (data[at] === 0xff && data[at + 1] === 0xff) at++; // padding
    if (at + 4 > data.length && !(data[at] === 0xff && data[at + 1] === 0xd9)) throw damaged();
    if (data[at] !== 0xff) throw damaged();
    const marker = data[at + 1];
    if (marker === 0xd9) break;
    const size = data.readUInt16BE(at + 2);
    let end = at + 2 + size;
    if (size < 2 || end > data.length) throw damaged();
    const name = data.toString('latin1', at + 4, Math.min(end, at + 10));
    if (marker === 0xe1 && name.startsWith('Exif')) orientation = readOrientation(data.subarray(at + 10, end)) ?? orientation;
    // Of the extra blocks (E1–EF, comments) only the colour profile and Adobe's colour marker affect how it looks.
    const extra = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    const needed = !extra || (marker === 0xe2 && name.startsWith('ICC_')) || (marker === 0xee && name.startsWith('Adobe'));
    if (marker === 0xda) {
      // Picture data runs until the next real marker.
      while (end + 1 < data.length && !(data[end] === 0xff && data[end + 1] !== 0 && data[end + 1] !== 0xff && (data[end + 1] < 0xd0 || data[end + 1] > 0xd7))) end++;
      if (end + 1 >= data.length) throw damaged();
    }
    if (needed) keep.push(data.subarray(at, end));
    at = end;
  }
  return Buffer.concat([Buffer.from([0xff, 0xd8]), ...(orientation > 1 ? [orientationBlock(orientation)] : []), ...keep, Buffer.from([0xff, 0xd9])]);
}

function readOrientation(tiff: Buffer) {
  try {
    const little = tiff.toString('latin1', 0, 2) === 'II';
    const u16 = (i: number) => (little ? tiff.readUInt16LE(i) : tiff.readUInt16BE(i));
    const first = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let i = 0; i < u16(first); i++) {
      const entry = first + 2 + i * 12;
      if (u16(entry) === 0x0112) {
        const value = u16(entry + 8);
        return value >= 1 && value <= 8 ? value : null;
      }
    }
  } catch {
    // Unreadable details: they are thrown away anyway.
  }
  return null;
}

/** An Exif block that says only which way up the photo goes. */
function orientationBlock(orientation: number) {
  const tiff = Buffer.from('4d4d002a0000000800010112000300000001000000000000' + '0000', 'hex');
  tiff.writeUInt16BE(orientation, 18);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([header, body]);
}

export function cleanPng(data: Buffer) {
  const keep = [data.subarray(0, 8)];
  for (let at = 8; ; ) {
    if (at + 12 > data.length) throw damaged();
    const end = at + 12 + data.readUInt32BE(at);
    if (end > data.length) throw damaged();
    const type = data.toString('latin1', at + 4, at + 8);
    if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)) keep.push(data.subarray(at, end));
    if (type === 'IEND') return Buffer.concat(keep);
    at = end;
  }
}

export function cleanWebp(data: Buffer) {
  const keep = [Buffer.from(data.subarray(0, 12))];
  const stop = Math.min(data.length, 8 + data.readUInt32LE(4));
  for (let at = 12; at + 8 <= stop; ) {
    const size = data.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    if (at + 8 + size > data.length) throw damaged();
    const type = data.toString('latin1', at, at + 4);
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = Buffer.from(data.subarray(at, end));
      if (type === 'VP8X') chunk[8] &= ~0x0c; // no longer has Exif or XMP
      keep.push(chunk);
    }
    at = end;
  }
  const out = Buffer.concat(keep);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

/** Renames the boxes holding such details to "free" (ignored by players), so a big video needn't be rewritten. */
async function cleanMp4(file: FileHandle) {
  const { size: total } = await file.stat();
  const blank = async (from: number, to: number) => {
    const zeros = Buffer.alloc(Math.min(64 * 1024, to - from));
    for (let at = from; at < to; at += zeros.length) await file.write(zeros, 0, Math.min(zeros.length, to - at), at);
  };
  const walk = async (from: number, to: number, inside: string) => {
    for (let at = from; at + 8 <= to; ) {
      const head = await readAt(file, at, 16);
      if (head.length < 8) return;
      let size = head.readUInt32BE(0);
      let start = 8;
      if (size === 1 && head.length === 16) {
        size = Number(head.readBigUInt64BE(8));
        start = 16;
      } else if (size === 0) size = to - at;
      if (size < start) return;
      const end = Math.min(at + size, to);
      const type = head.toString('latin1', 4, 8);
      if (type === 'udta' || type === 'meta' || (type === 'uuid' && inside === '')) {
        await file.write('free', at + 4, 'latin1');
        await blank(at + start, end);
      } else if (type === 'moov' || type === 'trak') await walk(at + start, end, type);
      at += size;
    }
  };
  await walk(0, total, '');
}
