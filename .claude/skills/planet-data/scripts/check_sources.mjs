#!/usr/bin/env node
// Are the game's data sources alive, and may a web page read them? Run it from anywhere:
//   node check_sources.mjs            all sources       node check_sources.mjs live      only what the game uses today
import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import { spawnSync } from 'node:child_process';
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' } }).status); // cloud machines reach the internet through a proxy, which Node only uses when told so at the start
const all = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../references/sources.json', import.meta.url)), 'utf8')), want = process.argv[2], list = want ? all.filter((s) => s.use === want) : all;
const ORIGIN = 'https://kmatiq.github.io';
const one = async (s) => { const t = Date.now(); try {
    const r = await fetch(s.url, { headers: { Origin: ORIGIN }, signal: AbortSignal.timeout(40000) }), b = await r.arrayBuffer(), c = r.headers.get('access-control-allow-origin'), type = (r.headers.get('content-type') || '').split(';')[0];
    const busy = r.status === 429, bad = busy ? '' : !r.ok ? 'HTTP ' + r.status : b.byteLength < 200 ? 'almost empty' : s.zoom && !type.startsWith('image/') ? 'not a picture: ' + type : '', cors = c === '*' || c === ORIGIN;
    return { ok: !bad && (cors || !!s.cors), row: [bad || (busy ? 'busy (429)' : 'ok'), cors ? 'yes' : s.cors || 'NO', (b.byteLength / 1024).toFixed(0) + ' KB', ((Date.now() - t) / 1000).toFixed(1) + ' s'] };
  } catch (e) { return { ok: false, row: [e.name === 'TimeoutError' ? 'no answer in 40 s' : e.message, '?', '-', '-'] }; } };
const res = await Promise.all(list.map(one)); let bad = 0;
list.forEach((s, i) => { const r = res[i]; if (!r.ok) bad++; console.log((r.ok ? '  ' : '! ') + [s.use.padEnd(6), s.world.padEnd(14), s.what.slice(0, 58).padEnd(58), ...r.row.map((x, k) => x.padEnd([14, 14, 8, 6][k]))].join(' ')); });
console.log(`${list.length - bad} of ${list.length} fine (columns: answer, readable from our page, size, time). "busy" = too many calls from this internet address; players have their own.`); process.exitCode = bad ? 1 : 0;
