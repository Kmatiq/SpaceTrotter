#!/usr/bin/env node
// Before | after picture for every name found in both folders. node pair.cjs <before-dir> <after-dir> <outdir> [--only a,b]
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'); const [,, A, B, O, , only] = process.argv;
if (!O) { console.log('usage: pair.cjs <before-dir> <after-dir> <outdir> [--only a,b]'); process.exit(1); } fs.mkdirSync(O, { recursive: true });
for (const f of fs.readdirSync(A).filter((x) => x.endsWith('.png') && fs.existsSync(path.join(B, x)) && (!only || only.split(',').some((o) => x.includes(o))))) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(A, f), '-i', path.join(B, f), '-filter_complex', '[0]format=rgb24,pad=iw+6:ih:0:0:white[a];[1]format=rgb24[b];[a][b]hstack', path.join(O, f)]); console.log(path.join(O, f)); }
