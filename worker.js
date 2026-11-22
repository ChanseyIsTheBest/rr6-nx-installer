// rr6-nx-installer (from kameo-nx-installer, renut-nx-webinstaller): makes the package off the page's thread and streams
// the zip to the download service worker (sw.js). From kameo-nx-installer's worker.js (bejeweled3-nx-installer's,
// nfsmw-nx-installer's download stream, GPL-3.0).
//
// It checks the game, makes the game's shaders from the player's default.xex (lib/shaders.js, 2026-11-22: the NRO
// carries none; the GLSL on glsl_worker.js and the DKSH cache on uam_worker.js workers, as renut-nx-webinstaller does),
// packs the game files (lib/lz4b.js on pack_worker.js, one per core: the three RRM archives as LZ4 blocks, every other
// file but default.xex as ZXC blocks, 2026-11-11) and writes the zip.
import createRenutHlslModule from './wasm/renut_hlsl.mjs';
import createLzxModule from './wasm/lzx.mjs';
import { CODECS, codecFor, pack, SUFFIX } from './lib/lz4b.js';
import { glslMaker, uamCompile, workerPool } from './lib/pool.js';
import { makeShaderFiles } from './lib/shaders.js';
import { ZipWriter } from './lib/zip.js';
// 2026-11-21 (the user: "rencoding audio as opus and videos as h.265 copy what culdcept saga does"): the music as
// Opus (NAME.opcm: pack_bgm.bin and each DLC music pack) and the movies as H.265 (NAME.sfd.hevc), as
// culdcept-nx-installer does (credit culdcept-nx).
import { canEncodeOpus, makeOpcm } from './lib/opcm.js';
import { canEncodeHevc, reencodeSfd } from './lib/sfdh.js';

const ROOT = 'switch/rr6-nx';
// The share of a file left after packing, for the size of the download before it is known (rr6-nx's measures).
const KEPT = { lz4: 0.80, zxc: 0.94, opus: 0.095, hevc: 0.225 };  // hevc: 2026-11-21, ZXC-packed (about 0.9 of 0.25)
// The movies' H.265 bitrate as a share of their MPEG-1 video's, and a keyframe every GOP frames (rr6-nx's
// tools/hevc_sfd_pack.py measures; docs/progress-log.md).
const MOVIE_FRACTION = 0.35, MOVIE_GOP = 120;
const log = (text) => postMessage({ type: 'log', text });

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function sha256(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

// A release file, checked against the SHA-256 the manifest gives for it.
async function fetchChecked(name, hash) {
  const bytes = await fetchBytes(`./release/${name}`);
  const got = await sha256(bytes);
  if (hash && got !== hash) throw new Error(`release/${name} is not the one the manifest names (${got})`);
  return bytes;
}

// Sends every write as one chunk, and only when the download has asked for more ("pull").
function portSink(port) {
  let credits = 0, cancelled = false, waiting = null;
  port.onmessage = ({ data }) => {
    if (data.type === 'pull') credits++;
    else if (data.type === 'cancel') cancelled = true;
    if (waiting) { const wake = waiting; waiting = null; wake(); }
  };
  return {
    async write(bytes) {
      while (!credits) {
        if (cancelled) throw new Error('the download was cancelled');
        await new Promise((resolve) => (waiting = resolve));
      }
      if (cancelled) throw new Error('the download was cancelled');
      credits--;
      const copy = bytes.slice();
      port.postMessage({ type: 'chunk', buffer: copy.buffer }, [copy.buffer]);
    },
    async close() { port.postMessage({ type: 'end' }); },
    fail(message) { port.postMessage({ type: 'error', message }); },
  };
}

// The game's files: { path (in the game folder), size, read(offset, length) } from the page's Files, or for
// test/browser.html from the test server (HTTP range requests). A file inside a disc image has the image as its file
// and its offset there (lib/xiso.js).
function gameFiles(entries) {
  return entries.map((e) => ({
    path: e.path,
    size: e.size,
    read: e.file
      ? async (offset, length) => {
          const at = (e.offset || 0) + offset;
          return new Uint8Array(await e.file.slice(at, at + length).arrayBuffer());
        }
      : async (offset, length) => {
          const r = await fetch(e.url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
          if (!r.ok) throw new Error(`${e.url}: HTTP ${r.status}`);
          return new Uint8Array(await r.arrayBuffer());
        },
  }));
}

async function* blobChunks(blob, size = 8 << 20) {
  for (let at = 0; at < blob.size; at += size)
    yield new Uint8Array(await blob.slice(at, Math.min(blob.size, at + size)).arrayBuffer());
}

async function* chunks(file, size = 8 << 20) {
  for (let at = 0; at < file.size; at += size) yield await file.read(at, Math.min(size, file.size - at));
}

// count pack_worker.js workers, each started and ready, as lib/pool.js takes them
function startWorkers(count) {
  return Promise.all(Array.from({ length: count }, () => new Promise((resolve, reject) => {
    const w = new Worker('./pack_worker.js', { type: 'module' });
    w.onerror = (e) => reject(new Error(`pack_worker.js: ${e.message}`));
    w.addEventListener('message', ({ data }) => {
      if (data.ready) resolve({ w, version: data.version, zxcVersion: data.zxcVersion, post: (m, t) => w.postMessage(m, t),
                                onMessage: (cb) => w.addEventListener('message', ({ data: d }) => cb(d)) });
    }, { once: true });
  })));
}

// The shader step's workers (glsl_worker.js, uam_worker.js), as lib/shaders.js takes them: { run, stop() }.
async function shaderTool(script, count, wrap) {
  const workers = await Promise.all(Array.from({ length: count }, () => new Promise((resolve, reject) => {
    const w = new Worker(script, { type: 'module' });
    w.onerror = (e) => reject(new Error(`${script}: ${e.message}`));
    w.addEventListener('message', ({ data }) => {
      if (data.ready) resolve({ w, post: (m, t) => w.postMessage(m, t),
                                onMessage: (cb) => w.addEventListener('message', ({ data: d }) => cb(d)) });
    }, { once: true });
  })));
  return { run: wrap(workerPool(workers)), stop: () => workers.forEach((x) => x.w.terminate()) };
}

const quiet = () => ({ print: () => {}, printErr: () => {} });

self.onmessage = async ({ data }) => {
  const sink = portSink(data.port);
  const started = performance.now();
  const seconds = () => Math.round((performance.now() - started) / 1000);
  let workers = [];
  try {
    const manifest = JSON.parse(new TextDecoder().decode(await fetchBytes('./release/manifest.json')));
    const files = gameFiles(data.entries);
    const xex = files.find((f) => f.path.toLowerCase() === 'default.xex');
    if (!xex) throw new Error('no default.xex in the folder: choose the folder the game was extracted to');
    const xexBytes = await xex.read(0, xex.size);
    const xexHash = await sha256(xexBytes);
    const build = manifest.builds.find((b) => b.xex_sha256 === xexHash);
    if (!build) throw new Error(`this default.xex is not one this release supports (SHA-256 ${xexHash})`);

    // compile: the DKSH cache made here (the page's recommended choice); without it the Switch compiles each shader
    // as the game first needs it, and pipeline_list.bin is left out (with the list and no cache, the console's
    // prebuild workers would compile every shader in it at the start)
    const compile = data.compile !== false;
    log('Downloading the program and its files...');
    const nro = await fetchChecked(build.nro, build.nro_sha256);
    const extras = await Promise.all(build.files.filter((f) => compile || !f.with_cache)
      .map(async (f) => ({ ...f, bytes: await fetchChecked(f.source, f.sha256) })));

    // the bar: the shaders take the time, the zip the bytes
    const cores = Math.max(1, Math.min(16, (navigator.hardwareConcurrency || 4) - 1));
    const shaderShare = compile ? 0.4 : 0.25;
    // A GLSL worker (Pyodide, numpy, DXC) holds about 0.5 GB: at most 8, fewer on a device with less memory
    // (navigator.deviceMemory, in GB, Chromium only). uam workers are small: one per core.
    const glslThreads = Math.max(1, Math.min(cores, 8, navigator.deviceMemory || 8));
    const { made } = await makeShaderFiles({
      manifest, build, xex: xexBytes, nro, files, fetchRelease: fetchChecked, compile,
      tools: {
        cores, glslThreads,
        translator: await createRenutHlslModule(quiet()),
        lzx: await createLzxModule(quiet()),
        startGlsl: (n) => shaderTool('./glsl_worker.js', n, glslMaker),
        startUam: (n) => shaderTool('./uam_worker.js', n, uamCompile),
      },
      log,
      progress: (f) => postMessage({ type: 'progress', fraction: f * shaderShare }),
    });

    // the packing workers: one per core but one (the zip and the reads run here)
    workers = await startWorkers(cores);
    const pool = workerPool(workers);
    const compress = (bytes, codec) =>
      pool.run({ bytes, codec, level: CODECS[codec].level, block: CODECS[codec].block }, [bytes.buffer]).then((r) => r.bytes);
    const version = (v) => `${Math.floor(v / 10000)}.${Math.floor(v / 100) % 100}.${v % 100}`;
    log(`LZ4 ${version(workers[0].version)} and ZXC ${version(workers[0].zxcVersion)} ready on ${cores} threads ` +
        `(${seconds()} s).`);

    // the re-encodes the page asked for, when this browser has the encoders (WebCodecs)
    const options = data.options || {};
    const opus = !!options.audio && await canEncodeOpus();
    const hevc = !!options.movies && await canEncodeHevc();
    if (options.audio && !opus) log('This browser has no Opus encoder: the music is packed as it is.');
    if (options.movies && !hevc) log('This browser has no H.265 encoder: the movies are packed as they are.');
    let mpeg1 = null;
    if (hevc) {
      const { default: createMpeg1Module } = await import('./wasm/mpeg1.mjs');
      mpeg1 = await createMpeg1Module();
    }
    const reencoded = (path) => (opus && path.toLowerCase() === 'pack_bgm.bin' ? 'opus' :
                                 hevc && path.toLowerCase().endsWith('.sfd') ? 'hevc' : null);
    const dlc = gameFiles(data.dlc || []);
    const game = files.filter((f) => !f.path.startsWith('$SystemUpdate/'));
    const totalIn = nro.length + extras.reduce((n, f) => n + f.bytes.length, 0) + made.reduce((n, [, b]) => n + b.length, 0) +
                    game.reduce((n, f) => n + f.size, 0) + dlc.reduce((n, f) => n + f.size, 0);
    let doneIn = 0;
    const counted = (n) => {
      doneIn += n;
      postMessage({ type: 'progress', fraction: shaderShare + (1 - shaderShare) * doneIn / totalIn });
    };
    // the zip's size is known only once the files are packed: the download starts without one (KEPT of each)
    const kind = (f) => reencoded(f.path) || codecFor(f.path);
    const estimate = totalIn - game.reduce((n, f) => n + (kind(f) ? f.size * (1 - KEPT[kind(f)]) : 0), 0) -
                     (opus ? dlc.reduce((n, f) => n + f.size * (1 - KEPT.opus), 0) : 0);
    postMessage({ type: 'start', estimate });

    const zip = new ZipWriter(sink);
    await zip.addBytes(`${ROOT}/rr6-nx.nro`, nro); counted(nro.length);
    for (const f of extras) { await zip.addBytes(`${ROOT}/${f.path}`, f.bytes); counted(f.bytes.length); }
    for (const [name, bytes] of made) { await zip.addBytes(`${ROOT}/${name}`, bytes); counted(bytes.length); }
    let packedIn = 0, packedOut = 0, opusIn = 0, opusOut = 0, hevcIn = 0, hevcOut = 0;
    for (const f of game) {
      const re = reencoded(f.path);
      if (re) {
        const t0 = performance.now();
        log(`Re-encoding ${f.path} (${(f.size / 1048576).toFixed(0)} MB) to ${re === 'opus' ? 'Opus' : 'H.265'}...`);
        const bytes = await f.read(0, f.size);
        let out = null, why = null, name = null;
        try {
          if (re === 'opus') {
            const r = await makeOpcm(bytes, 128000);
            out = r.opcm; why = r.why; name = `${f.path}.opcm`;
          } else {
            const r = await reencodeSfd(bytes, mpeg1, { fraction: MOVIE_FRACTION, gop: MOVIE_GOP });
            out = r.bytes; why = r.why; name = `${f.path}.hevc`;
          }
        } catch (e) {
          why = e.message || String(e);
        }
        if (out) {
          let size = out.size;
          if (re === 'hevc') {
            // rr6-nx (2026-11-21, the user: "add ZXC packing it's worth it"): the movie as ZXC blocks, NAME.hevc.lz4b,
            // about a tenth smaller (the SFD bytes it keeps from the original compress; the H.265 frames do not). The
            // game reads it through its .lz4b reader (rex/filesystem/sfd_hevc.h). The Opus music does not get smaller.
            name += SUFFIX;
            const asFile = { size: out.size, read: async (o, n) => new Uint8Array(await out.slice(o, o + n).arrayBuffer()) };
            size = await zip.addStream(`${ROOT}/game_root/${name}`, pack(asFile, compress, { codec: 'zxc', inFlight: cores * 4 }));
          } else {
            await zip.addFile(`${ROOT}/game_root/${name}`, out.size, blobChunks(out));
          }
          counted(f.size);
          if (re === 'opus') { opusIn += f.size; opusOut += size; } else { hevcIn += f.size; hevcOut += size; }
          log(`  ${name}: ${(size / 1048576).toFixed(1)} MB (${(size / f.size * 100).toFixed(1)} %), ` +
              `${((performance.now() - t0) / 1000).toFixed(0)} s`);
          continue;
        }
        log(`  ${f.path} is packed as it is: ${why}`);
      }
      const codec = codecFor(f.path);
      if (codec) {
        const t0 = performance.now();
        // the large files by name (the RRM archives and the videos over 50 MB); the small ones only in the summary
        const named = f.size > 50 * 1048576;
        if (named) log(`Packing ${f.path} (${(f.size / 1048576).toFixed(0)} MB, ${codec.toUpperCase()})...`);
        const size = await zip.addStream(`${ROOT}/game_root/${f.path}${SUFFIX}`,
                                         pack(f, compress, { codec, inFlight: cores * 4, onRaw: counted }));
        packedIn += f.size;
        packedOut += size;
        const s = (performance.now() - t0) / 1000;
        if (named) {
          log(`  ${f.path}${SUFFIX}: ${(size / 1048576).toFixed(0)} MB (${(size / f.size * 100).toFixed(1)} %), ` +
              `${s.toFixed(0)} s (${(f.size / 1048576 / Math.max(s, 0.001)).toFixed(0)} MB/s)`);
        }
      } else {
        await zip.addFile(`${ROOT}/game_root/${f.path}`, f.size, chunks(f), (c) => counted(c.length));
      }
    }
    for (const f of dlc) {
      // a music pack with its track as Opus: the package cut to its header, and P.opcm the whole package
      if (opus) {
        let r = null;
        try {
          r = await makeOpcm(await f.read(0, f.size), 128000);
        } catch (e) {
          log(`  ${f.path}: kept as it is (${e.message || e})`);
        }
        if (r && r.opcm && r.header) {
          await zip.addBytes(`${ROOT}/dlc/${f.path}`, r.header);
          await zip.addFile(`${ROOT}/dlc/${f.path}.opcm`, r.opcm.size, blobChunks(r.opcm));
          counted(f.size);
          opusIn += f.size;
          opusOut += r.header.length + r.opcm.size;
          continue;
        }
      }
      await zip.addFile(`${ROOT}/dlc/${f.path}`, f.size, chunks(f), (c) => counted(c.length));
    }
    const total = await zip.finish();
    log(`The game files: ${(packedIn / 1048576).toFixed(0)} MB packed to ${(packedOut / 1048576).toFixed(0)} MB, ` +
        `${((packedIn - packedOut) / 1048576).toFixed(0)} MB saved.`);
    if (opusIn) log(`The music as Opus: ${(opusIn / 1048576).toFixed(0)} MB to ${(opusOut / 1048576).toFixed(0)} MB.`);
    if (hevcIn) log(`The movies as H.265: ${(hevcIn / 1048576).toFixed(0)} MB to ${(hevcOut / 1048576).toFixed(0)} MB.`);
    for (const x of workers) x.w.terminate();
    postMessage({ type: 'done', seconds: seconds(), size: total });
  } catch (error) {
    for (const x of workers) x.w.terminate();
    const message = error.message || String(error);
    sink.fail(message);
    postMessage({ type: 'error', message });
  }
};
