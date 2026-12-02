# rr6-nx-installer

Version 1.0.3.1, for **rr6-nx 1.0.3.1**: Ridge Racer 6 on the Nintendo Switch (homebrew), by ChanseyIsTheBest.

This page makes the Switch package from **your own copy** of the game. It runs entirely in your browser: your game files are
not uploaded, and none of the game's files come with rr6-nx.

## What you need

- Your **Xbox 360 disc** of Ridge Racer 6 as an `.iso` image, or the folder it was extracted to, with `default.xex` and the
  `RRM.DAT`, `RRM2.DAT` and `RRM3.DAT` archives in it.
- Optional: the game's **DLC** packages (music packs, cars), as the Xbox 360 packages you have.
- A desktop **Chromium browser** (Chrome, Edge, Brave...), about 4 GB of free memory (the shaders are made on up to
  eight threads) and about 4 GB of free disk space for the download (6 GB without the re-encodes below).
- A Switch that runs homebrew (Atmosphère) with **Sphaira**, and an SD card with about 4 GB free (6 GB without the re-encodes).

## How to use it

1. Open the page. To run it on your own computer: `python serve.py 8193 .` in this folder, then open
   http://127.0.0.1:8193/.
2. **Choose your game**: the disc image (`.iso`) or the extracted folder. The page checks that it is the supported version.
3. Optional: **add the DLC** packages, or a folder of them.
4. Press **Create rr6-nx.zip**. The page first makes the game's shaders from your `default.xex` and compiles them for
   the Switch (under a minute on a desktop computer), then the zip downloads while it is made; keep the page open
   until it finishes. Leave **Compile the shaders for the Switch here** ticked: unticked, the Switch compiles each
   shader the first time the game draws with it, and the first races stutter.
5. **Updating from rr6-nx 1.0.2, 1.0.2.1 or 1.0.3:** only the NRO changed, so you can replace `switch/rr6-nx/rr6-nx.nro` alone and
   skip the rest. From an older rr6-nx, delete its `switch/rr6-nx/game_root` and `switch/rr6-nx/dlc` folders first: an
   unpacked file left there (an `RRM.DAT`, or 1.0.0's videos and music) is used instead of the packed one. If you had
   the DLC with 1.0.1, also delete `switch/rr6-nx/renut/0000000000000000`: 1.0.1 unpacked the DLC's music there (about
   2 GB), which 1.0.2 no longer reads. **Keep `switch/rr6-nx/renut/B13EBABEBABEBABE`: that folder holds your save.**
6. Extract `rr6-nx.zip` to the **root of the SD card**. It makes `switch/rr6-nx/`.
7. On the Switch, open **Sphaira**, find Ridge Racer 6, press **X** to open Options and choose **Install Forwarder**, make
   sure **Address Space** is **39-bit**, choose **Create Forwarder**, then start the game from the **Home Screen**.

## Smaller game files

With the page's defaults the music is re-encoded to **Opus** and the movies to **H.265** first, then the game files are
packed:

- **The music** (`pack_bgm.bin`, 730 MB, and the DLC's music packs): **Opus at 128 kbit/s**, written as `NAME.opcm`
  (`lib/opcm.js`; rr6-nx reads it as the 16-bit PCM it was, `sdk/include/rex/filesystem/opus_pcm.h`). The game's music
  becomes 67 MB, the 41 DLC packs about a tenth of their size (the package's header beside its `.opcm`). Needs the
  browser's Opus encoder (WebCodecs).
- **The movies** (37 Sofdec `.sfd`, 2.3 GB): **H.265** pictures in the movie's own stream (`lib/sfdh.js`, `NAME.hevc`,
  then ZXC-packed as below), about 35 % of their size: 825 MB. The Switch's video hardware decodes them (NVDEC), not the
  CPU. Needs the browser's H.265 encoder (WebCodecs, a recent graphics card).

Unticked, or without the encoder, a file is packed as it is. The game files are packed on all of the computer's cores and go to the SD card with `.lz4b` added to their names. rr6-nx
reads them as the files they were (`sdk/src/filesystem/lz4_blocks.cpp` in rr6-nx), decompressing only the blocks a read
needs. Each file gets the codec that suits how the game reads it:

- The three **RRM archives** (3 GB), which the game's loading screens read: **LZ4 HC level 9 in 256 KB blocks**, about
  2.4 GB. LZ4 decompresses at about 590 MB/s on the console.
- **Every other file** (the videos, the music and the sound packs, 3.2 GB), read while they play: **ZXC level 7 in 512 KB
  blocks**, about 2.97 GB. ZXC packs them smaller than LZ4 does; it decompresses slower (about 200 MB/s on the console),
  which they never notice.
- `default.xex` is copied as it is.

About 3.4 GB on the SD card in all with the re-encodes (the disc's files are 6.2 GB), 5.4 GB without them. Loading is
a little quicker than with rr6-nx 1.0.0, whose decoder for the archives was slower than LZ4's own (rr6-nx's console runs
of 2026-11-11). The ZXC files need rr6-nx 1.0.1 or later, the `.opcm` and `.hevc` files 1.0.2: the zip carries its
NRO.

The format (`lib/lz4b.js`), little-endian: a 32-byte header (`RXLZ4BLK`, the version: 1 for LZ4 blocks, 2 for ZXC blocks;
the block size, the file's size, the block count), the blocks back to back (a block that does not get smaller is stored as
it is), a u32 per block with its stored size, and a 16-byte footer (the index's offset, `RXLZ4END`). rr6-nx's
`tools/lz4b_pack.py` (LZ4) and `tools/zxcb_pack.cpp` (ZXC) make the same files on a PC, and `tools/test_lz4_blocks.cpp`
checks either.

## Settings

`switch/rr6-nx/config.toml` holds your options, with a comment on each: the language (by default the Switch's), SMAA, the
game's MSAA (off by default), rumble (on), the DLC's car Unlock Keys (off: the music packs always load) and the
controls. Every other setting is built into the NRO. Delete the file and the game
writes it again at the next start.

## If something goes wrong

- Crash logs are written to `switch/rr6-nx/logs/`.
- The page says the game is not supported: rr6-nx supports one `default.xex`, the one the release's `manifest.json` names.

## How it works

The rest of this file is for developers.

Since 2026-11-22 the NRO carries none of the game's shaders: the page makes them from the player's `default.xex`, as
renut-nx-webinstaller (Banjo-Kazooie: Nuts & Bolts) and renut_nx_ultimate_installer do (`lib/shaders.js`, the same
code in the page's worker and in `test/shaders_node.mjs`):

1. **The containers**: Ridge Racer 6 keeps all 176 in `default.xex` (version 0x0E, XDK 2.0.2135's compiler). The page
   decrypts and decompresses the executable (`lib/xex.js`, LZX in `wasm/lzx`) and takes the containers whose SHA-256
   the build lists (`lib/sources.js`).
2. **Renut's translator** (`wasm/renut_hlsl`, rr6-nx's XenosRecomp in WebAssembly; it converts the 0x0E containers and
   names them by the XXH3 of their original bytes, as the NRO looks them up).
3. **The GLSL chain** on up to eight `glsl_worker.js` workers (`lib/chain.js`): early alpha, DXC, SPIRV-Cross and
   rr6-nx's Python passes, run unchanged in Pyodide (`py/`, `tools/sync_from_base.py --base <rr6-nx>`) ->
   **deko3d_glsl.bin** (`lib/package.js`, version 2: the GLSL and the shader table's numbers).
4. **deko3d_shaders.bin**: every variant of `release/variants.txt` (2,018: the console's and Ryujinx's pipeline lists,
   with the guesses rr6-nx's cache uses) compiled by uam in WebAssembly (`wasm/uam`, the console's compiler) on one
   `uam_worker.js` per core. Unticked, this step and `pipeline_list.bin` are left out: the Switch then compiles each
   shader as the game first needs it.

Then it packs the game files (`lib/lz4b.js`, on `pack_worker.js` workers running `wasm/lz4.wasm`, LZ4 1.10.0's HC built
by `wasm/src/lz4/build.sh`, and `wasm/zxc.wasm`, ZXC 0.15.0 built by `wasm/src/zxc/build.sh`), and streams `rr6-nx.zip`
to a download through the service worker (`sw.js`). The zip's size is known only once the files are packed, so the
download starts without one.

Of the 176 shaders' GLSL, 161 are rr6-nx's native chain's byte for byte; the other 15 differ by DXC's version (the
page's is v2025.1): other temporaries' numbers, the same program. Their variants get their own keys in the cache, which
the NRO computes from the same GLSL, so the console compiles nothing (Ryujinx, 2026-11-22: `uam 0 compiles`).

`release/` is filled by `tools/make_release.py` from an rr6-nx tree: the NRO (built with
`-DBANJO_RENUT_RELEASE_SHADERS=ON`: no game shader in it; the tool refuses one with a GLSL package), `config.toml`,
`shader_common.h` (the translator's header), `variants.txt` (rr6-nx's `tools/deko3d_variant_cache.py
--export-variants`) and `pipeline_list.bin`, with `manifest.json` naming each one's SHA-256, the supported
`default.xex`'s and its 176 shaders'. `node test/shaders_node.mjs <game> --reference` then adds the SHA-256 of the
shader files the page makes, so it can say whether the player's are the release's. After a change to rr6-nx's
translator or Python passes, run `tools/sync_from_base.py --base <rr6-nx>` and rebuild `wasm/renut_hlsl`
(`BANJO_NX=<rr6-nx> bash wasm/src/translator/build_wasm_translator.sh`).

## Tests (Node 24, from this folder)

| Test | What it checks |
|---|---|
| `test/shaders_node.mjs <game> [--out=<folder>] [--native-glsl=<rr6-nx>/out/deko3d_shaders_ult/glsl_opt] [--reference]` | the shader step as the page runs it (`lib/shaders.js` on worker threads): the 176 shaders, the 2,018 variants, the GLSL against rr6-nx's native chain; `--out` writes the two shader files for a console or Ryujinx run |
| `test/pack_node.mjs <out> <file>...` | the packer as the page runs it (`lib/lz4b.js`, `wasm/lz4.mjs` and `wasm/zxc.mjs` on worker threads, each file by the rule above); check its files with rr6-nx's `tools/test_lz4_blocks.cpp` |
| `test/browser.html` (with `python serve.py 8193 . --test-files <game> --test-out <zip>`) | `worker.js` in a browser, the zip read as it streams: every entry's CRC; then `test/check_zip.py <zip> <game>`: every file against the original (the ZXC ones through rr6-nx's reader test), the shader files against the reference build's; `?compile=0` leaves the DKSH cache for the Switch. Run it in a headless Chrome (`chrome --headless=new --remote-debugging-port=9333 --user-data-dir=<scratch> <url>`; the page's title becomes `DONE` or `FAILED`): the Claude app's browser pane cannot start a worker from inside a worker |

Outputs of the tests are game data: never commit or share them.

## License

GPL-3.0 (see [LICENSE](LICENSE)). Third-party components are listed in [NOTICES.md](NOTICES.md). The page is built on
kameo-nx-installer and [renut-nx-webinstaller](https://github.com/ChanseyIsTheBest/renut-nx-webinstaller).

Ridge Racer is a trademark of Bandai Namco Entertainment; the icon artwork is © Bandai Namco Entertainment. This project is
not affiliated with or endorsed by Bandai Namco or Nintendo.
