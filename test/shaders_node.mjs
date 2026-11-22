// rr6-nx-installer (2026-11-22): the page's shader step (lib/shaders.js) in Node, on a game folder:
//   node test/shaders_node.mjs <game folder> [--out=<folder>] [--no-compile] [--threads=N] [--glsl-threads=N]
//        [--native-glsl=<rr6-nx's out/deko3d_shaders_ult/glsl_opt>] [--reference]
// --out writes deko3d_glsl.bin and deko3d_shaders.bin there (for a console or Ryujinx run with them).
// --native-glsl counts the shaders whose GLSL is the native chain's byte for byte (the rest differ by DXC's version:
// the page's DXC is v2025.1, the native build's older). --reference writes the shader files' SHA-256 into the build's
// entry of release/manifest.json (the page then says whether the player's are the release's).
// From renut_nx_ultimate_installer's test/full_node.mjs. Its outputs are game data: never commit or share them.
import fs from 'node:fs';
import path from 'node:path';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { glslMaker, uamCompile, workerPool } from '../lib/pool.js';
import { makeShaderFiles } from '../lib/shaders.js';
import { sha256 } from '../lib/sources.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const [gameDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const opt = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes(`--${k}`);
if (!gameDir) {
  console.error('usage: node test/shaders_node.mjs <game folder> [--out=<folder>] [--no-compile] [--native-glsl=<folder>] [--reference]');
  process.exit(2);
}
const T0 = performance.now();
const stamp = () => `[${((performance.now() - T0) / 1000).toFixed(0).padStart(4)} s]`;

// the files of a folder as the page sees them: { path (with /), size, read(offset, length) }
function folderFiles(dir) {
  return fs.readdirSync(dir, { recursive: true }).map(String).filter((p) => fs.statSync(path.join(dir, p)).isFile()).sort()
    .map((p) => {
      const full = path.join(dir, p);
      return {
        path: p.split(path.sep).join('/'),
        size: fs.statSync(full).size,
        read: async (offset, length) => {
          const fd = fs.openSync(full, 'r');
          try {
            const buf = Buffer.alloc(length);
            const n = fs.readSync(fd, buf, 0, length, offset);
            return new Uint8Array(buf.buffer, buf.byteOffset, n);
          } finally { fs.closeSync(fd); }
        },
      };
    });
}

// count workers of a test/*_node.mjs script, each started and ready, as lib/shaders.js takes them
async function tool(script, count, wrap) {
  const workers = await Promise.all(Array.from({ length: count }, async () => {
    const w = new Worker(path.join(here, script));
    await new Promise((resolve, reject) => { w.once('message', resolve); w.once('error', reject); });
    return { post: (m, t) => w.postMessage(m, t), onMessage: (cb) => w.on('message', cb), w };
  }));
  return { run: wrap(workerPool(workers)), stop: () => workers.forEach((x) => x.w.terminate()) };
}

const manifestPath = path.join(root, 'release', 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const fetchRelease = async (name, hash) => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(root, 'release', name)));
  const got = await sha256(bytes);
  if (hash && got !== hash) throw new Error(`release/${name} is not the one the manifest names (${got})`);
  return bytes;
};
const imp = async (f) => (await import(pathToFileURL(path.join(root, 'wasm', f)).href)).default;
const quiet = () => ({ print: () => {}, printErr: () => {} });
const cores = Number(opt('threads', Math.max(1, availableParallelism() - 1)));

const files = folderFiles(gameDir);
const xexFile = files.find((f) => f.path.toLowerCase() === 'default.xex');
if (!xexFile) throw new Error(`no default.xex in ${gameDir}`);
const xex = await xexFile.read(0, xexFile.size);
const xexHash = await sha256(xex);
const entry = manifest.builds.find((b) => b.xex_sha256 === xexHash);
if (!entry) throw new Error(`this default.xex is not one the release supports (SHA-256 ${xexHash})`);
const nro = await fetchRelease(entry.nro, entry.nro_sha256);
let shown = 0;
const compile = !flag('no-compile');
const { made, report } = await makeShaderFiles({
  manifest, build: entry, xex, nro, files, fetchRelease, compile,
  tools: {
    cores,
    glslThreads: Number(opt('glsl-threads', Math.min(cores, 8))),
    translator: await (await imp('renut_hlsl.mjs'))(quiet()),
    lzx: await (await imp('lzx.mjs'))(quiet()),
    startGlsl: (n) => tool('glsl_worker_node.mjs', n, glslMaker),
    startUam: (n) => tool('uam_worker_node.mjs', n, uamCompile),
  },
  log: (t) => console.log(`${stamp()} ${t}`),
  progress: (f) => { const now = performance.now(); if (now - shown > 20000 || f === 1) { shown = now; console.log(`${stamp()} ${(100 * f).toFixed(0)} %`); } },
});
const { glsl, ...summary } = report;
console.log(`${stamp()} ${JSON.stringify(summary)}`);
const out = opt('out', '');
if (out) {
  fs.mkdirSync(out, { recursive: true });
  for (const [name, bytes] of made) fs.writeFileSync(path.join(out, name), bytes);
  console.log(`${made.map(([n, b]) => `${n} ${b.length.toLocaleString()} bytes`).join(', ')} -> ${out}`);
}
const nativeGlsl = opt('native-glsl', '');
if (nativeGlsl && glsl) {
  // the GLSL the page made against the native chain's (rr6-nx's out/deko3d_shaders_ult/glsl_opt)
  const dec = new TextDecoder();
  let same = 0, absent = 0;
  const differ = [];
  for (const s of glsl) {
    const p = path.join(nativeGlsl, `${s.name}.glsl`);
    if (!fs.existsSync(p)) { absent++; continue; }
    if (fs.readFileSync(p, 'utf8') === dec.decode(s.glsl)) same++; else differ.push(s.name);
  }
  console.log(`native GLSL (${nativeGlsl}): ${same} the same, ${differ.length} differ, ${absent} not there` +
              (differ.length ? ` (${differ.slice(0, 6).join(', ')}${differ.length > 6 ? ', ...' : ''})` : ''));
  const keep = opt('keep-glsl', '');
  if (keep) {
    fs.mkdirSync(keep, { recursive: true });
    for (const s of glsl) fs.writeFileSync(path.join(keep, `${s.name}.glsl`), s.glsl);
  }
}
if (flag('reference')) {
  entry.deko3d_glsl_sha256 = report.glslSha256;
  if (report.cacheSha256) entry.deko3d_shaders_sha256 = report.cacheSha256;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`release/manifest.json: the reference shader files of ${entry.edition} written`);
}
process.exit(0);
