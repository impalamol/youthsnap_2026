import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Downloads the model of cutout.ts once, and only keeps it if it is exactly the one that was checked. */
const URL_ = 'https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx';
const SHA256 = '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9';

const res = await fetch(URL_);
if (!res.ok) throw new Error(`The model couldn't be downloaded (${res.status}).`);
const data = Buffer.from(await res.arrayBuffer());
if (createHash('sha256').update(data).digest('hex') !== SHA256) throw new Error('The downloaded model is not the expected file.');
writeFileSync(fileURLToPath(new URL('../models/modnet.onnx', import.meta.url)), data);
console.log('Saved models/modnet.onnx');
