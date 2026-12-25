#!/usr/bin/env node
// How heavy is one frame, compared with another version? Same scenes, same machine, one version after the other.
// node cost.cjs <scenes.json> [--size 320x180] [--only a,b] [--phone 1] <address of old version> <address of new version>     (--phone 1: as on a touch screen, where the game draws less)
const { chromium } = require('playwright'); const fs = require('fs'); const pos = [], opt = { size: '320x180', only: '', phone: '' };
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) opt[a.slice(2)] = process.argv[++i]; else pos.push(a); }
if (pos.length < 2) { console.log('usage: cost.cjs <scenes.json> [--size 320x180] [--only a,b] [--phone 1] <url> [<url> ...]'); process.exit(1); }
const only = opt.only && opt.only.split(','), S = JSON.parse(fs.readFileSync(pos[0], 'utf8')).filter((s) => !s.ui && !s.sun && (!only || only.some((o) => s.name.includes(o)))), [W, H] = opt.size.split('x').map(Number), out = {};
(async () => { for (const u of pos.slice(1)) {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface'] });
  const p = await (await b.newContext({ viewport: { width: W, height: H }, ...(opt.phone ? { isMobile: true, hasTouch: true } : {}) })).newPage(); let open = 0, last = Date.now(); p.on('request', () => { open++; last = Date.now(); }); const done = () => { open--; last = Date.now(); }; p.on('requestfinished', done); p.on('requestfailed', done);
  await p.addInitScript(() => { const P = GPURenderPassEncoder.prototype, d = P.draw; P.draw = function (...a) { if (!window.__blind) d.apply(this, a); }; });
  await p.goto(u); await p.waitForFunction(() => window.spaceroam, null, { timeout: 60000 }); await p.evaluate(() => { __blind = true; spaceroam.switchStarSystem('sol'); }); await p.keyboard.press('KeyH'); await p.keyboard.press('KeyP');
  for (const s of S) {
    await p.evaluate((s) => { __blind = true; if (s.date) spaceroam.setDate(s.date); if (s.tele) spaceroam.teleport(...s.tele); else spaceroam.flyTo(s.body, s.lat, s.lon, s.alt, s.pitch, s.head); }, s); if (s.weather) { await p.waitForTimeout(400); await p.evaluate((w) => spaceroam.setWeather(w, true), s.weather); }
    const t = Date.now(); await p.waitForTimeout(1500); while ((open > 0 || Date.now() - last < 1500) && Date.now() - t < 15000) await p.waitForTimeout(200);
    const ms = await p.evaluate(async () => { const wait = async (k) => { const f = spaceroam.frame; while (spaceroam.frame < f + k) await new Promise((r) => setTimeout(r, 4)); }; __blind = false; await wait(2); const t = performance.now(); await wait(3); return (performance.now() - t) / 3; });
    (out[s.name] = out[s.name] || []).push(ms); console.log('  ' + new URL(u).host, s.name, Math.round(ms) + ' ms'); }
  await b.close(); }
for (const k in out) console.log(k.padEnd(22), out[k].map((x) => String(Math.round(x)).padStart(6) + ' ms').join(' '), out[k].length > 1 ? '  x' + (out[k][out[k].length - 1] / out[k][0]).toFixed(2) : ''); })();
