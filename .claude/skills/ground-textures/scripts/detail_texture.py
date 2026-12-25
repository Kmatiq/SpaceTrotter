#!/usr/bin/env python3
"""Any close-up picture of ground (ComfyUI, a photo, Poly Haven) -> a small seamless detail texture for the game.

  python3 detail_texture.py in.png out.jpg [--size 512] [--color] [--preview preview.jpg]

What it does: cuts a square, removes large light and dark areas (they would show up as a repeating pattern), makes the left/right and
top/bottom edges fit together, evens out the contrast and saves. Grey by default: the game multiplies it with the real colour from orbit.
It prints how visible the seam is. Needs numpy and Pillow."""
import argparse, os, numpy as np
from PIL import Image
ap = argparse.ArgumentParser(); ap.add_argument('src'); ap.add_argument('out'); ap.add_argument('--size', type=int, default=512); ap.add_argument('--color', action='store_true'); ap.add_argument('--preview'); a = ap.parse_args()
im = Image.open(a.src).convert('RGB'); s = min(im.size); im = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2))
N = a.size; over = N // 4; M = N + over; im = im.resize((M, M), Image.LANCZOS); x = np.asarray(im).astype(np.float32) / 255
def seam(t): # step across the edge compared with the usual step between neighbours: about 1 = invisible
    g = t.mean(-1); inside = (np.abs(np.diff(g, axis=0)).mean() + np.abs(np.diff(g, axis=1)).mean()) / 2; return (np.abs(g[0] - g[-1]).mean() + np.abs(g[:, 0] - g[:, -1]).mean()) / 2 / max(inside, 1e-6)
before = seam(np.asarray(im.resize((N, N), Image.LANCZOS)).astype(np.float32) / 255)
low = np.stack([np.asarray(Image.fromarray(x[..., c]).resize((7, 7), Image.BOX).resize((M, M), Image.BICUBIC)) for c in range(3)], -1) # only the big shapes
x = x / np.maximum(low, .02) * low.mean((0, 1))
def wrap(t): # fade the extra strip at the end into the beginning; sqrt weights keep the contrast in the middle of the fade
    w = (np.arange(over) + .5) / over; w = w * w * (3 - 2 * w); k = w[:, None, None]; m = t.mean((0, 1)); head = (t[:over] - m) * np.sqrt(k) + (t[N:N + over] - m) * np.sqrt(1 - k) + m; return np.concatenate([head, t[over:N]], 0)
x = wrap(x); x = wrap(x.transpose(1, 0, 2)).transpose(1, 0, 2)
if not a.color: g = x.mean(-1, keepdims=True); x = np.repeat((g - g.mean()) / max(g.std(), 1e-6) * .16 + .5, 3, -1) # middle grey = no change
x = np.clip(x, 0, 1); out = Image.fromarray((x * 255 + .5).astype(np.uint8)); out = out if a.color else out.convert('L'); out.save(a.out, quality=88)
if a.preview: p = Image.new('RGB', (N * 3, N * 3)); [p.paste(out.convert('RGB'), (i * N, j * N)) for i in range(3) for j in range(3)]; p.resize((900, 900), Image.LANCZOS).save(a.preview, quality=88)
print('seam %.2f -> %.2f (about 1 is invisible), %dx%d, %d KB' % (before, seam(x), N, N, os.path.getsize(a.out) // 1024))
