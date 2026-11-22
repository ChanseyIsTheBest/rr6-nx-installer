#!/usr/bin/env python3
"""rr6-nx-installer: fills release/ from an rr6-nx tree, and release/manifest.json with every file's SHA-256 and the
supported default.xex's.

  python tools/make_release.py --nro <NRO> [--rr6 <rr6-nx>] [--xex <default.xex>] [--config <config.toml>]
                               [--pipelines <pipeline_list.bin>] [--variants <variants.txt>] [--version 1.0.2]

2026-11-22 (the user: "compile them and extract them in browser like banjo"): the page makes the game's shaders from
the player's default.xex (lib/shaders.js), so the release carries none of them:
  rr6-nx.nro          built with -DBANJO_RENUT_RELEASE_SHADERS=ON and BANJO_RENUT_SHADER_DIR=app/out/renut_switch_ult_release
                      (rr6-nx's tools/renut_release_shaders.py: the shader table without SPIR-V, no GLSL package): this
                      tool stops when the NRO still holds one
  config.toml         the player's settings file (app/rr6_switch.toml)
  shader_common.h     the translator's header (rr6-nx's app/thirdparty/reblue-XenosRecomp/XenosRecomp)
  variants.txt        every shader variant the page compiles into the console's DKSH cache: rr6-nx's
                      tools/deko3d_variant_cache.py --export-variants with the arguments of the cache it replaces
                      (out/browser_shaders/variants.txt; docs/progress-log.md has the command)
  pipeline_list.bin   the pipelines the console prebuilds at the start (only with the cache: "with_cache")
  manifest.json       the version; per build: default.xex's SHA-256, the NRO's and every file's, the variants', and
                      the game's shaders ("shaders": the SHA-256 of each container in default.xex, all 176 of them,
                      version 0x0E). test/shaders_node.mjs --reference then adds the SHA-256 of the shader files the
                      page makes, so it can say whether the player's are the release's.
The shaders are rr6-nx's out/renut_shader_dump (tools/rr6_shader_dump.py): each must be in default.xex's image
(out/renut_image.bin), found here as rr6_shader_dump.py finds them. The NRO must read .lz4b files (rr6-nx's
sdk/src/filesystem/lz4_blocks.cpp, 2026-11-10).
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import struct

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RELEASE = os.path.join(HERE, 'release')
MAGIC = re.compile(rb'\x10\x2a(\x0e|\x11)[\x00\x01]')


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def image_containers(data):
    """rr6-nx's tools/rr6_shader_dump.py containers(), aligned: the dump was made with it."""
    for m in MAGIC.finditer(data):
        o = m.start()
        if o % 4 or o + 0x24 > len(data):
            continue
        version = data[o + 2]
        virt, phys = struct.unpack_from('>II', data, o + 4)
        if version == 0x0E:
            defs, consts, info = struct.unpack_from('>III', data, o + 12)
            ok = 0x18 <= virt < 0x10000 and 0 < phys < 0x100000 and o + virt + phys <= len(data) and \
                defs < virt and consts < virt and 0x18 <= info < virt
        else:
            ct, dt, so = struct.unpack_from('>III', data, o + 0x10)
            ok = 0x24 <= virt < 0x10000 and 0 < phys < 0x100000 and o + virt + phys <= len(data) and \
                ct < virt and dt < virt and 0x24 <= so < virt - 8
        if ok:
            yield data[o:o + virt + phys]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--rr6', default=os.path.join(os.path.dirname(HERE), 'rr6-nx'))
    ap.add_argument('--nro', required=True)
    ap.add_argument('--xex', default=None)
    ap.add_argument('--config', default=None)
    ap.add_argument('--pipelines', default=None)
    ap.add_argument('--variants', default=None)
    ap.add_argument('--version', default='1.0.2')
    a = ap.parse_args()
    rr6 = a.rr6
    xex = a.xex or os.path.join(rr6, 'app', 'assets', 'default.xex')
    sources = {
        'rr6-nx.nro': a.nro,
        'config.toml': a.config or os.path.join(rr6, 'app', 'rr6_switch.toml'),
        'pipeline_list.bin': a.pipelines or os.path.join(rr6, 'out', 'console_runs', 'cache2b', 'pipeline_list_after.bin'),
        'variants.txt': a.variants or os.path.join(rr6, 'out', 'browser_shaders', 'variants.txt'),
        'shader_common.h': os.path.join(rr6, 'app', 'thirdparty', 'reblue-XenosRecomp', 'XenosRecomp', 'shader_common.h'),
    }
    for src in list(sources.values()) + [xex]:
        if not os.path.isfile(src):
            raise SystemExit(f'missing: {src}')
    nro = open(a.nro, 'rb').read()
    if b'BDKG\x01\x00\x00\x00' in nro:
        raise SystemExit(f'{a.nro} holds a GLSL package (game shaders): build it with -DBANJO_RENUT_RELEASE_SHADERS=ON '
                         'and BANJO_RENUT_SHADER_DIR=app/out/renut_switch_ult_release')

    # the game's shaders: every container of the dump, found in default.xex's image
    dump = os.path.join(rr6, 'out', 'renut_shader_dump')
    wanted = {n: open(os.path.join(dump, n), 'rb').read() for n in sorted(os.listdir(dump)) if n.endswith('.bin')}
    image = open(os.path.join(rr6, 'out', 'renut_image.bin'), 'rb').read()
    in_image = {sha256_bytes(c) for c in image_containers(image)}
    missing = [n for n, blob in wanted.items() if sha256_bytes(blob) not in in_image]
    if missing:
        raise SystemExit(f'{len(missing)} of the {len(wanted)} shaders are not in default.xex: {", ".join(missing[:8])}')
    image_sha256 = sorted({sha256_bytes(blob) for blob in wanted.values()})
    print(f'shaders: {len(wanted)}, all in default.xex')

    os.makedirs(RELEASE, exist_ok=True)
    old = os.path.join(RELEASE, 'deko3d_shaders.bin')
    if os.path.exists(old):
        os.remove(old)  # the page makes it now
        print('deko3d_shaders.bin: removed (the page compiles it)')
    hashes = {}
    for name, src in sources.items():
        shutil.copyfile(src, os.path.join(RELEASE, name))
        hashes[name] = sha256(os.path.join(RELEASE, name))
        print(f'{name:20s} {os.path.getsize(src):>10,} bytes  {hashes[name][:16]}  <- {src}')
    variants = sum(1 for line in open(sources['variants.txt'], encoding='utf-8') if line.strip())
    manifest = {
        'version': a.version,
        'shader_common_sha256': hashes['shader_common.h'],
        'builds': [{
            'edition': 'Xbox 360 disc',
            'xex_sha256': sha256(xex),
            'nro': 'rr6-nx.nro',
            'nro_sha256': hashes['rr6-nx.nro'],
            'files': [
                {'path': 'config.toml', 'source': 'config.toml', 'sha256': hashes['config.toml']},
                {'path': 'pipeline_list.bin', 'source': 'pipeline_list.bin', 'sha256': hashes['pipeline_list.bin'],
                 'with_cache': True},
            ],
            'variants_sha256': hashes['variants.txt'],
            'shaders': {'image_sha256': image_sha256, 'records': []},
        }],
    }
    with open(os.path.join(RELEASE, 'manifest.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, indent=2)
        f.write('\n')
    print(f'manifest.json: default.xex {manifest["builds"][0]["xex_sha256"][:16]}, version {a.version}, '
          f'{len(image_sha256)} shaders, {variants} variants')


if __name__ == '__main__':
    main()
