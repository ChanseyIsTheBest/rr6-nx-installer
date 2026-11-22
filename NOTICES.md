# Third-party notices

rr6-nx-installer is a fork of kameo-nx-installer, itself built on
[renut-nx-webinstaller](https://github.com/ChanseyIsTheBest/renut-nx-webinstaller) (GPL-3.0).

| Component | Where | License |
|---|---|---|
| kameo-nx-installer, [bejeweled3-nx-installer](https://github.com/ChanseyIsTheBest/bejeweled3-nx-installer) and [sa2-nx-installer](https://github.com/ChanseyIsTheBest/sa2-nx-installer) by ChanseyIsTheBest: this page's starting point (the page, the worker, the zip writer, the disc image reader, the worker pool, the test server) | `app.js`, `worker.js`, `lib/zip.js`, `lib/xiso.js`, `lib/pool.js`, `serve.py` | GPL-3.0 |
| [nfsmw-nx-installer](https://github.com/StevensND/nfsmw-nx-installer) by StevensND: the download service worker and the worker's download stream (through bejeweled3-nx-installer), the zip writer | `sw.js`, `worker.js`, `lib/zip.js` | GPL-3.0 |
| [LZ4](https://github.com/lz4/lz4) 1.10.0 by Yann Collet: `lz4.c`, `lz4.h`, `lz4hc.c`, `lz4hc.h`, unmodified (the copy in peggle2-nx-installer) | `wasm/src/lz4/`, `wasm/lz4.*` | BSD 2-Clause (`wasm/src/lz4/LICENSE`) |
| [ZXC](https://github.com/hellobertrand/zxc) 0.15.0 by Bertrand Lebonnois: its library, unmodified but for `zxc_driver.c` left out (the same commit rr6-nx decodes with) | `wasm/src/zxc/`, `wasm/zxc.*` | BSD 3-Clause (`wasm/src/zxc/LICENSE`) |
| [rapidhash](https://github.com/Nicoshev/rapidhash) by Nicolas De Carli, bundled with ZXC | `wasm/src/zxc/src/lib/vendors/rapidhash.h`, `wasm/zxc.*` | MIT (`wasm/src/zxc/THIRD_PARTY_NOTICES`) |
| [culdcept-nx-installer](https://github.com/ChanseyIsTheBest/culdcept-nx-installer) by ChanseyIsTheBest: the music and movie re-encodes' method (the browser's Opus and H.265 encoders), `lib/audio.js` and `lib/movies.js` (adapted as `lib/opcm.js` and `lib/sfdh.js`), the WebAssembly decoder's build | `lib/opcm.js`, `lib/sfdh.js`, `wasm/src/mpeg1/` | GPL-3.0 |
| [FFmpeg](https://ffmpeg.org) 4.4 (rr6-nx's `sdk/thirdparty/FFmpeg`): libavcodec's MPEG-1 video decoder and libavutil, built with that decoder only | `wasm/mpeg1.*` | LGPL-2.1-or-later |
| [renut_nx_ultimate_installer](https://github.com/ChanseyIsTheBest/renut_nx_ultimate_installer) and [renut-nx-webinstaller](https://github.com/ChanseyIsTheBest/renut-nx-webinstaller) by ChanseyIsTheBest: the shader step (2026-11-22), its modules and workers | `lib/shaders.js` (from `lib/install.js`), `lib/build.js`, `lib/chain.js`, `lib/glsl_job.js`, `lib/package.js`, `lib/variants.js`, `lib/uam.js`, `lib/nro.js`, `lib/py.js`, `lib/sources.js`, `lib/xex.js`, `lib/xexp.js`, `lib/cpdb.js`, `glsl_worker.js`, `uam_worker.js`, `tools/sync_from_base.py`, `test/*_worker_node.mjs`, `test/shaders_node.mjs` | GPL-3.0 |
| rr6-nx's shader tools (from the ultimate base, banjo-nx and katamari-nx), run unchanged in Pyodide: `tools/deko3d_glsl.py`, `tools/deko3d_glsl_opt.py` (and its shader lists), `tools/early_alpha.py`, `tools/renut_early_alpha.py` | `py/` | GPL-3.0 |
| [reNut](https://github.com/masterspike52/reNut) by masterspike52: the renderer whose shader chain this page runs, reused with its author's permission | throughout the chain | as its repository states |
| XenosRecomp ([hedge-dev](https://github.com/hedge-dev/XenosRecomp) and contributors), in reNut's version as rr6-nx carries it | `wasm/renut_hlsl.*`, `release/shader_common.h` | MIT |
| [uam](https://github.com/devkitPro/uam) by fincs (with Mesa's GLSL compiler and the nouveau codegen), with SwitchWakerHD's patches and banjo-nx's passes, as rr6-nx's `app/thirdparty/uam` | `wasm/uam.*`, `wasm/src/uam/` | uam: zlib License; Mesa: MIT and others (see its sources) |
| [DirectXShaderCompiler](https://github.com/microsoft/DirectXShaderCompiler) v2025.1 with SPIRV-Tools and SPIRV-Headers, and the `dxc_web.cpp` wrapper, as built by nfsmw-nx-installer (from bejeweled3-nx-installer) | `wasm/dxc_web.*` | NCSA (LLVM); SPIRV-Tools: Apache-2.0; SPIRV-Headers: MIT; the wrapper: GPL-3.0 |
| [SPIRV-Cross](https://github.com/KhronosGroup/SPIRV-Cross) (commit `22b22f56`), unmodified | `wasm/spirv_cross.*` | Apache-2.0 |
| [Pyodide](https://pyodide.org) 0.27.7 (CPython 3.12 for WebAssembly) and its numpy 2.0.2 wheel, unmodified | `vendor/pyodide/` | Pyodide: MPL-2.0; CPython: PSF License; numpy: BSD-3-Clause |
| [libmspack](https://www.cabextract.org.uk/libmspack/) by Stuart Caie: the LZX decoder (through katamari-nx-installer) | `wasm/lzx.*` | LGPL-2.1 |
| [xxHash](https://github.com/Cyan4973/xxHash) and [{fmt}](https://github.com/fmtlib/fmt), in the translator | `wasm/renut_hlsl.*` | BSD-2-Clause; MIT |
| [Emscripten](https://emscripten.org) 6.0.11 runtime and the musl libc it links | `wasm/*.mjs`, `wasm/*.wasm` | MIT and NCSA |

`wasm/lz4.*` is built by `wasm/src/lz4/build.sh`, `wasm/zxc.*` by `wasm/src/zxc/build.sh`, `wasm/renut_hlsl.*` by
`wasm/src/translator/build_wasm_translator.sh` and `wasm/uam.*` by `wasm/src/uam/build_wasm_uam.sh` (both from rr6-nx's
sources: `BANJO_NX=<rr6-nx>`; Emscripten 6.0.11).

The licenses of the software in the NRO are listed in rr6-nx's repository, with its source code.
