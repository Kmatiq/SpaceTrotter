#!/usr/bin/env node
// Measures how fast Google's 3D city blocks come in and whether bare ground shows between them. Draws nothing, so the game runs at nearly full speed. See ../SKILL.md
// node city-load.cjs <address> [--at 51.5215,-0.134,60,-12,330] [--move still|turn|fly|tour] [--size 1988x1215] [--touch 1] [--seconds 20] [--log 1]
const { chromium } = require('playwright');
const opt = { at: '51.5215,-0.134,60,-12,330', move: 'still', size: '1988x1215', touch: '', seconds: '20', log: '' }, pos = [];
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) opt[a.slice(2)] = process.argv[++i]; else pos.push(a); }
if (!pos.length) { console.log('usage: city-load.cjs <address: http://localhost:5173/ or the real site> [--at lat,lon,alt,pitch,heading] [--move still|turn|fly|tour] [--size WxH] [--touch 1] [--seconds 20] [--log 1]'); process.exit(1); }
const [w, h] = opt.size.split('x').map(Number), touch = !!opt.touch, proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
(async () => {
  const br = await chromium.launch({ proxy, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface'] });
  const page = await (await br.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, ignoreHTTPSErrors: !!proxy })).newPage(); let files = 0; page.on('pageerror', (e) => console.log('ERROR', String(e).slice(0, 200))); page.on('response', (r) => { if (/tile\.googleapis/.test(r.url()) && !/\.json|root/.test(r.url())) files++; });
  await page.addInitScript(() => { try { localStorage.setItem('spacetrotter.datanote', '1'); } catch (e) { /* empty page */ } const P = window.GPURenderPassEncoder && GPURenderPassEncoder.prototype; if (P) P.draw = function () {}; });
  await page.goto(pos[0] + '?headless&g3d&nopics'); await page.waitForFunction(() => window.spaceroam && spaceroam.frame > 5, null, { timeout: 60000 }); await page.evaluate(() => spaceroam.setDate('2026-06-26T12:40:00Z')); await page.waitForTimeout(800);
  const [la, lo, alt, pitch, head] = opt.at.split(',').map(Number), pose = [la, lo, alt, pitch, head];
  if (opt.move === 'tour') { await page.evaluate(() => { spaceroam.flyTo('earth', 48.84, 2.3, 300, -12, 0); }); await page.waitForTimeout(500); await page.evaluate(() => spaceroam.tourStart(8)); await page.waitForTimeout(8500); } // over Paris, at the first stop else { await page.evaluate(([a, b]) => spaceroam.flyTo('earth', a, b, 40000, -30, 0), pose); await page.waitForTimeout(4000); }
  if (opt.move === 'turn') { await page.evaluate((p) => spaceroam.flyTo('earth', ...p), pose); await page.waitForTimeout(16000); }
  const r = await page.evaluate(async ([p, move, T]) => { const t0 = performance.now(), log = [], o = { first: null, near: null, wide: null, done: null, bare: 0 }; let t = 0, last = 0, calm = 0;
    if (move === 'tour') spaceroam.tourStep(1); else if (move === 'turn') spaceroam.flyTo('earth', p[0], p[1], p[2], p[3], p[4] + 180); else if (move === 'fly') setInterval(() => spaceroam.flyTo('earth', p[0], p[1] + (0.25 * (performance.now() - t0)) / 111320 / Math.cos(p[0] / 57.3), p[2], p[3], 90), 30); else spaceroam.flyTo('earth', ...p); // fly: 250 m/s to the east
    while (t < T) { await new Promise((q) => setTimeout(q, 50)); t = (performance.now() - t0) / 1000; const g = spaceroam.g3d, m = g.gap * 6371008.8, dt = t - last; last = t; if (g.vis) { o.first ??= +t.toFixed(1); if (m < 500) o.bare += dt; else o.near ??= +t.toFixed(1); if (m > 3000) o.wide ??= +t.toFixed(1); }
      if (!log.length || t - log[log.length - 1].t > 1) log.push({ t: +t.toFixed(1), onScreen: g.drawn.length, inMemory: g.tiles, loading: g.fly, bareGroundAt: Math.round(m) + ' m', MB: Math.round(g.tex / 1e6) }); calm = g.vis && g.fly === 0 ? calm + 1 : 0; if (calm === 10) { o.done ??= +(t - 0.5).toFixed(1); if (move === 'still' || move === 'turn') break; } }
    return [o, log]; }, [pose, opt.move, +opt.seconds]);
  if (opt.log) for (const l of r[1]) console.log(JSON.stringify(l)); const o = r[0], s = (x) => (x === null ? 'not in time' : x + ' s');
  console.log(`${opt.move} ${opt.size}${touch ? ' touch' : ''}: first block ${s(o.first)} | covered within 500 m ${s(o.near)} | within 3 km ${s(o.wide)} | everything loaded ${s(o.done)} | bare ground nearer than 500 m for ${o.bare.toFixed(1)} s | ${files} blocks downloaded`); await br.close();
})().catch((e) => { console.log('FAILED', String(e).slice(0, 300)); process.exit(1); });
