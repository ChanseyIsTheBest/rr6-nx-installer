// rr6-nx-installer (2026-11-22, the user: "compile them and extract them in browser like banjo"): the game's shaders,
// made from the player's own default.xex, as renut-nx-webinstaller (banjo-nx) and renut_nx_ultimate_installer do. The
// page's worker (worker.js) and the Node test (test/shaders_node.mjs) both run this. From the ultimate installer's
// lib/install.js (its shader step), GPL-3.0.
//   1. the containers: all 176 of Ridge Racer 6's are in default.xex (version 0x0E), found in its decrypted,
//      decompressed image (lib/xex.js, the LZX step in wasm/lzx) by the SHA-256 the build lists (lib/sources.js);
//   2. Renut's translator (wasm/renut_hlsl, built from rr6-nx's XenosRecomp) and the GLSL chain on worker threads
//      (lib/chain.js: early alpha, DXC, SPIRV-Cross and rr6-nx's Python passes in Pyodide, py/)
//      -> deko3d_glsl.bin (version 2, lib/package.js: the GLSL and the shader table; the NRO carries no game shader);
//   3. with compile, every variant of release/variants.txt (rr6-nx's tools/deko3d_variant_cache.py --export-variants,
//      the console's and Ryujinx's pipeline lists) compiled by uam (wasm/uam, the console's compiler)
//      -> deko3d_shaders.bin, the console's DKSH cache. Without it the Switch compiles each shader as the game first
//      needs it (slow at first: not recommended).
import { compileVariants, makeGlsl, packageShaders, variantJobs } from './build.js';
import { nroShaders } from './nro.js';
import { gameContainers, sha256 } from './sources.js';
import { parseVariants } from './variants.js';

// build: the manifest's entry for this default.xex; xex, nro: their bytes; files: the game's files
// ([{ path, size, read(offset, length) }]); fetchRelease(name, sha256) -> bytes (checked); tools: { translator, lzx
// (Emscripten modules), cores, glslThreads, startGlsl(n), startUam(n) }, each start returning { run, stop() } over n
// workers (lib/pool.js); progress(fraction of this step). Returns { made: [[name, bytes]], report }.
export async function makeShaderFiles({ manifest, build, xex, nro, files, fetchRelease, tools, compile = true,
                                        log = () => {}, progress = () => {} }) {
  const began = performance.now();
  const seconds = () => Math.round((performance.now() - began) / 1000);
  const running = [];
  const stopAll = () => { for (const r of running.splice(0)) r.stop(); };
  // the shares of this step: the GLSL, then uam
  const glslShare = compile ? 0.7 : 1;
  const report = {};
  const made = [];
  try {
    const shaderCommon = await fetchRelease('shader_common.h', manifest.shader_common_sha256);
    const containers = await gameContainers(files, xex, build.shaders, tools.lzx, log);
    log(`Making the GLSL of ${containers.length} shaders on ${tools.glslThreads} threads...`);
    const glsl = await tools.startGlsl(tools.glslThreads);
    running.push(glsl);
    const errors = [];
    const { shaders: list, failed } = await makeGlsl(containers, tools.translator, glsl.run, shaderCommon, log,
                                                     (f) => progress(f * glslShare), (e) => errors.push(e));
    glsl.stop();
    if (failed) throw new Error(`${failed} shaders could not be made: ${errors.slice(0, 3).join('; ')}`);
    const glslPackage = packageShaders(list);
    made.push(['deko3d_glsl.bin', glslPackage]);
    report.shaders = list.length;
    report.glslSha256 = await sha256(glslPackage);
    report.glsl = list;  // [{ name, glsl (UTF-8), numbers }]: for the tests' comparisons
    if (compile) {
      // every variant the game uses (release/variants.txt), and the NRO's own shaders' (none in rr6-nx's release
      // NRO: all of Ridge Racer 6's are in default.xex)
      const variants = parseVariants(new TextDecoder().decode(await fetchRelease('variants.txt', build.variants_sha256)));
      const glslOf = new Map(list.map((s) => [s.name, s.glsl]));
      for (const [stem, text] of nroShaders(nro)) if (!glslOf.has(stem)) glslOf.set(stem, text);
      const { jobs } = variantJobs(variants, glslOf);
      log(`Compiling ${jobs.length} shader variants for the Switch on ${tools.cores} threads...`);
      const uam = await tools.startUam(tools.cores);
      running.push(uam);
      const compiled = await compileVariants(jobs, uam.run, tools.cores * 2, (f) => progress(glslShare + f * (1 - glslShare)));
      uam.stop();
      if (compiled.failures.length) {
        throw new Error(`${compiled.failures.length} shader variants did not compile: ${compiled.failures[0].error.slice(0, 200)}`);
      }
      made.push(['deko3d_shaders.bin', compiled.cache]);
      report.variants = jobs.length;
      report.cacheSha256 = await sha256(compiled.cache);
    }
    progress(1);
    const reference = build.deko3d_glsl_sha256 === report.glslSha256 &&
                      (!compile || build.deko3d_shaders_sha256 === report.cacheSha256);
    log(`Shaders done in ${seconds()} s: ${report.shaders} shaders` +
        (compile ? `, ${report.variants} variants` : ', left for the Switch to compile') +
        (build.deko3d_glsl_sha256 ? (reference ? ', the same as the release\'s reference build' : ' (not the reference build\'s)') : ''));
    return { made, report };
  } catch (error) {
    stopAll();
    throw error;
  }
}
