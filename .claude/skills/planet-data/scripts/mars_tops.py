#!/usr/bin/env python3
"""Makes public/mars/tops.dat: the tops of the Martian volcanoes, which NASA's 8-bit height map cuts off at 7,127 m.

    python3 mars_tops.py <folder for downloads> <out file>      (needs numpy; downloads about 100 MB from NASA's PDS)

Source: MOLA MEGDR, 32 samples per degree, and 128 per degree for Olympus Mons (NASA, public domain).
File, after gunzip, little-endian 16-bit: 0x4d54, number of blocks, samples per side, samples per degree, then the block ids
(row * 90 + column, 4 x 4 degrees, from 90 N 180 W), then all low bytes and all high bytes of zigzag differences in 8 m steps above 5,000 m.
"""
import gzip, os, struct, sys, urllib.request
import numpy as np

BASE = 'https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/'
PER_DEG, BLOCK, KEEP = 24, 4, 6700  # samples per degree, block size in degrees, a block is kept if it rises above this (m)


def rows(folder, name, url, first, last, width):
    """rows first..last of a big-endian 16-bit grid, downloaded once"""
    path = os.path.join(folder, name)
    if not os.path.exists(path):
        q = urllib.request.Request(BASE + url, headers={'Range': f'bytes={first * width * 2}-{last * width * 2 - 1}'})
        with urllib.request.urlopen(q, timeout=300) as r, open(path, 'wb') as f:
            f.write(r.read())
    return np.fromfile(path, '>i2').reshape(-1, width).astype(np.float32)


def sample(m, y, x, wrap):
    h, w = m.shape
    y = np.clip(y, 0, h - 1.001); y0 = y.astype(int); fy = y - y0; x0 = np.floor(x).astype(int); fx = x - x0
    c = (lambda i: i % w) if wrap else (lambda i: np.clip(i, 0, w - 1))
    return (m[y0, c(x0)] * (1 - fx) + m[y0, c(x0 + 1)] * fx) * (1 - fy) + (m[y0 + 1, c(x0)] * (1 - fx) + m[y0 + 1, c(x0 + 1)] * fx) * fy


def main(folder, out):
    os.makedirs(folder, exist_ok=True)
    a = rows(folder, 'm32.img', 'meg032/megt90n000fb.img', (90 - 48) * 32, (90 + 30) * 32, 11520)      # 48 N to 30 S
    o = rows(folder, 'oly.img', 'meg128/megt44n180hb.img', (44 - 26) * 128, (44 - 11) * 128, 11520)    # 26 N to 11 N, 180 to 270 E
    n = BLOCK * PER_DEG + 1; blocks, ids = [], []
    for r in range((90 - 48) // BLOCK + 1, (90 + 30) // BLOCK - 1):
        for c in range(360 // BLOCK):
            la, lo = np.meshgrid(90 - r * BLOCK - np.arange(n) / PER_DEG, -180 + c * BLOCK + np.arange(n) / PER_DEG, indexing='ij'); e = lo % 360
            h = sample(a, (48 - la) * 32 - .5, e * 32 - .5, True)
            if h.max() < KEEP: continue
            fine = (la < 25.9) & (la > 11.1) & (e > 180.1) & (e < 269.9)
            if fine.any():
                k = (-1.5, -.5, .5, 1.5); h = np.where(fine, sum(sample(o, (26 - la) * 128 - .5 + y, (e - 180) * 128 - .5 + x, False) for y in k for x in k) / 16, h)
            blocks.append(np.maximum(h, 5000)); ids.append(r * 90 + c)
    q = np.stack([np.round((b - 5000) / 8).astype(np.int32) for b in blocks]); d = q.copy()
    d[:, :, 1:] -= q[:, :, :-1]; d[:, 1:, 0] -= q[:, :-1, 0]; z = ((d << 1) ^ (d >> 31)).astype(np.uint16)
    raw = struct.pack('<4H', 0x4d54, len(blocks), n, PER_DEG) + np.array(ids, '<u2').tobytes() + (z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes()
    with open(out, 'wb') as f: f.write(gzip.compress(raw, 9, mtime=0))
    print(f'{len(blocks)} blocks, highest point {q.max() * 8 + 5000:,} m, {os.path.getsize(out):,} bytes')


if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
