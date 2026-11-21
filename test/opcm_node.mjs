// rr6-nx-installer (2026-11-21): lib/opcm.js against rr6-nx's tools/opus_pcm_pack.py, without a browser (Node has no
// WebCodecs: the Opus comes from the .opcm the tool made). For a game file and the tool's NAME.opcm of it:
//   1. lib/opcm.js finds the same PCM (streams, channels, rates, byte order, the file ranges);
//   2. its resampler gives the tool's 48 kHz samples (the first 20 s of each stream; the largest difference printed);
//   3. its writer, given the tool's Opus packets and pre-skips, writes the tool's file byte for byte.
//   node test/opcm_node.mjs GAME_FILE TOOL.opcm
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { findRegions, resample } from '../lib/opcm.js';
import * as opcm from '../lib/opcm.js';

const [src, tool] = process.argv.slice(2);
const d = new Uint8Array(readFileSync(src));
const t = new Uint8Array(readFileSync(tool));
const { regions, headerCut } = findRegions(d);
console.log(`${regions.length} streams, header cut ${headerCut}`);

// the tool's streams (rex/filesystem/opus_pcm.h)
const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
const u64 = (o) => v.getUint32(o, true) + v.getUint32(o + 4, true) * 0x100000000;
const nStreams = v.getUint32(12, true), strOff = u64(40);
let bad = 0;
const toolStreams = [];
for (let i = 0; i < nStreams; i++) {
  const o = strOff + 48 * i;
  const s = { channels: v.getUint16(o, true), rate: v.getUint32(o + 4, true), big: !!(v.getUint32(o + 8, true) & 1),
              preSkip: v.getUint32(o + 12, true), frames: u64(o + 16), n: v.getUint32(o + 24, true),
              sizesOff: u64(o + 32), pkOff: u64(o + 40) };
  const packets = [];
  let p = s.pkOff;
  for (let k = 0; k < s.n; k++) {
    const len = v.getUint16(s.sizesOff + 2 * k, true);
    packets.push(t.subarray(p, p + len));
    p += len;
  }
  s.packets = packets;
  toolStreams.push(s);
  const r = regions[i];
  if (!r || r.channels !== s.channels || r.rate !== s.rate || r.big !== s.big) {
    bad++;
    console.log(`stream ${i}: the tool's ${JSON.stringify({ c: s.channels, r: s.rate, b: s.big })}, here ${JSON.stringify(r)}`);
  }
}
console.log(`streams that differ: ${bad}`);

// 2. the resampler against numpy's (the tool's resample, through python)
const r0 = regions[0];
const take = Math.min(20 * r0.rate, 1 << 30);
const raw = [];
let left = take * r0.channels * 2;
for (const [off, n] of r0.ranges) {
  const k = Math.min(n, left);
  raw.push(d.subarray(off, off + k));
  left -= k;
  if (left <= 0) break;
}
const bytes = Buffer.concat(raw);
const x = new Float32Array(bytes.length / 2);
for (let i = 0; i < x.length; i++) {
  const lo = r0.big ? bytes[2 * i + 1] : bytes[2 * i], hi = r0.big ? bytes[2 * i] : bytes[2 * i + 1];
  x[i] = (((hi << 8) | lo) << 16 >> 16) / 32768;
}
const y = resample(x, r0.channels, r0.rate, 48000);
const py = execFileSync('python', ['-B', '-P', '-c', `
import sys, numpy as np
sys.path.insert(0, r'D:\\ridge racer 6\\rr6-nx\\tools')
import opus_pcm_pack as t
x = np.frombuffer(sys.stdin.buffer.read(), '<f4').reshape(-1, ${r0.channels})
sys.stdout.buffer.write(t.resample(x, ${r0.rate}, 48000).astype('<f4').tobytes())
`], { input: Buffer.from(x.buffer), maxBuffer: 1 << 30 });
const ref = new Float32Array(py.buffer, py.byteOffset, py.byteLength / 4);
let worst = 0;
for (let i = 0; i < Math.min(ref.length, y.length); i++) worst = Math.max(worst, Math.abs(ref[i] - y[i]));
console.log(`resampler: ${y.length / r0.channels} frames here, ${ref.length / r0.channels} by the tool; largest difference ${worst.toExponential(2)}`);

// 3. the writer with the tool's packets
const build = opcm.__test_build;
if (build) {
  const streams = toolStreams.map((s, i) => {
    const total = regions[i].ranges.reduce((a, [, n]) => a + n, 0);
    const fb = s.channels * 2;
    return { packets: s.packets, preSkip: s.preSkip, frames: s.frames, usable: total - (total % fb) };
  });
  const blob = build(d, regions, streams);
  const mine = new Uint8Array(await blob.arrayBuffer());
  let same = mine.length === t.length;
  if (same) for (let i = 0; i < t.length; i++) if (mine[i] !== t[i]) { same = false; console.log(`first difference at ${i}`); break; }
  console.log(`the writer: ${mine.length} bytes against the tool's ${t.length}: ${same ? 'byte for byte the same' : 'DIFFERENT'}`);
}
