#!/usr/bin/env node
// Real pictures of SpaceTrotter from a headless browser. See ../SKILL.md
// node shoot.cjs <scenes.json> <outdir> [--size 960x540] [--jobs 1] [--only name,name] [--query "&nog3d"] [--url http://localhost:5173/]
const { chromium } = require('playwright'); const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const pos = [], opt = { size: '960x540', jobs: '1', query: '', url: 'http://localhost:5173/', only: '' };
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) opt[a.slice(2)] = process.argv[++i]; else pos.push(a); }
if (pos.length < 2) { console.log('usage: shoot.cjs <scenes.json> <outdir> [--size WxH] [--jobs N] [--only a,b] [--query "&nog3d"] [--url http://localhost:5173/]'); process.exit(1); }
const [W, H] = opt.size.split('x').map(Number), out = path.resolve(pos[1]), only = opt.only ? opt.only.split(',') : null;
const queue = JSON.parse(fs.readFileSync(pos[0], 'utf8')).filter((s) => !only || only.some((o) => s.name.includes(o))); fs.mkdirSync(out, { recursive: true });
const DEG_PER_H = { earth: 15, mars: 14.598, luna: 0.50795 }; // how fast the ground turns under the Sun
const touch = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true }), SCREENS = { phone: touch(393, 851), fold: touch(859, 820), cover: touch(411, 820), coverside: touch(960, 331) }; // fold, cover, coverside = Galaxy Z Fold 8 Ultra: open, front screen, front screen held sideways (without the browser's bars)
const HARMLESS = /tle\.json|celestrak|cesium|favicon/i; // expected on a test server: no saved satellite file, and Cesium only answers on the live site and port 5173
function satellites() { // where the space stations are: CelesTrak does not answer browsers on test servers, so ask it from here (kept for 12 hours, as they wish)
  const f = path.join(os.tmpdir(), 'spacetrotter-tle.json'); try { if (Date.now() - fs.statSync(f).mtimeMs < 432e5) return fs.readFileSync(f, 'utf8'); } catch (e) { /* not saved yet */ }
  const d = {}; for (const id of [25544, 48274, 20580]) try { d[id] = JSON.parse(execFileSync('curl', ['-s', '-m', '15', `https://celestrak.org/NORAD/elements/gp.php?CATNR=${id}&FORMAT=json`], { encoding: 'utf8' }))[0]; } catch (e) { console.log('no tracking data for satellite ' + id); }
  if (Object.keys(d).length === 3) fs.writeFileSync(f, JSON.stringify(d)); return JSON.stringify(d); }
const tle = queue.some((s) => /iss|tiangong|hubble/.test(JSON.stringify([s.tele, s.js]))) ? satellites() : null;
const args = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface']; // software GPU: slow, but the picture is right

async function worker(id, browser) {
  let page = null, screen = null, last = null, open = 0, lastNet = Date.now(), errs = [], net = {};
  const frames = async (n) => { const f = await page.evaluate(() => spaceroam.frame); await page.waitForFunction((x) => spaceroam.frame >= x, f + n, { timeout: 300000, polling: 200 }); };
  const blind = (on) => page.evaluate((v) => { window.__blind = v; }, on);
  const settle = async (s) => { // load everything without drawing (frames are then almost free), draw the last few frames only
    const t = Date.now(), max = (s.max || 60) * 1000, quiet = (s.quiet || 3) * 1000; await blind(true); await frames(20); while ((open > 0 || Date.now() - lastNet < quiet || (await page.evaluate(() => !!spaceroam.busy))) && Date.now() - t < max) await page.waitForTimeout(300); await page.waitForTimeout(2500); await frames(5); await blind(false); // the extra seconds let new pictures fade in
     await frames(s.minF || 3); };
  const start = async (scr) => {
    if (page) await page.context().close(); screen = scr; last = null;
    page = await (await browser.newContext(SCREENS[scr] || { viewport: { width: W, height: H } })).newPage();
    await page.addInitScript(() => { const P = window.GPURenderPassEncoder && GPURenderPassEncoder.prototype; if (P) { const d = P.draw; P.draw = function (...a) { if (!window.__blind) d.apply(this, a); }; } });
    page.on('pageerror', (e) => errs.push('page: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !HARMLESS.test(m.text() + m.location().url)) errs.push((m.text() + ' ' + m.location().url).slice(0, 300)); }); if (tle) await page.route('**/tle.json', (q) => q.fulfill({ contentType: 'application/json', body: tle }));
    page.on('request', () => { open++; lastNet = Date.now(); }); const done = () => { open--; lastNet = Date.now(); }; page.on('requestfailed', done); page.on('requestfinished', done);
    page.on('response', (r) => { try { const h = new URL(r.url()).host; if (h && !/localhost/.test(h)) { const n = net[h] || (net[h] = [0, 0]); n[0]++; n[1] += +(r.headers()['content-length'] || 0); } } catch (e) { /* page is gone */ } });
    await page.goto(opt.url + '?headless' + opt.query); const sad = await (await page.waitForFunction(() => window.spaceroam ? 'ok' : /Something went wrong|WebGPU is not|does not support/i.test(document.body.innerText) && document.body.innerText, null, { timeout: 120000 })).jsonValue();
    if (sad !== 'ok') { queue.length = 0; throw new Error('the game did not start: ' + sad.replace(/\s*\n+\s*/g, ' / ')); } // no point in trying the other scenes
    await page.evaluate(() => { localStorage.setItem('spacetrotter.datanote', '1'); spaceroam.switchStarSystem('sol'); }); await blind(true); await frames(3);
  };
  while (queue.length) {
    const s = queue.shift(), t = Date.now(), before = JSON.parse(JSON.stringify(net));
    try {
      if (page) await blind(true); const want = s.ui && s.ui !== true ? s.ui : s.ui ? 'desktop-ui' : 'clean';
      if (!page || screen !== want) { await start(want); if (!s.ui) { await page.keyboard.press('KeyH'); await page.keyboard.press('KeyP'); } } // clean = no help, no HUD (photo mode)
      const date = s.date || '2026-06-20T12:00:00Z'; if (date !== last) { await page.evaluate((d) => spaceroam.setDate(d), date); last = date; await frames(3); } // never the date of the scene before: two lists would show two different moments
      if (s.sun) { // turn the clock until the Sun stands sun.elev degrees above the horizon at lat/lon, in the morning (am) or evening (pm)
        await page.evaluate((b) => spaceroam.teleport(b, 3, 0, 0), s.body); await frames(2); const v = await page.evaluate(() => spaceroam.view()), D = Math.PI / 180; // az 0 = straight above the sub-solar point
        const c = (Math.sin(s.sun.elev * D) - Math.sin(s.lat * D) * Math.sin(v.lat * D)) / (Math.cos(s.lat * D) * Math.cos(v.lat * D)), hour = Math.acos(Math.max(-1, Math.min(1, c))) / D;
        const d = (((v.lon - (s.lon + (s.sun.side === 'pm' ? -hour : hour))) % 360) + 360) % 360; last = new Date(v.ms + (d / DEG_PER_H[s.body]) * 36e5).toISOString();
        await page.evaluate((x) => spaceroam.setDate(x), last); await frames(3); }
      if (s.day) await page.evaluate(async () => { const w = () => new Promise((o) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(o)))), t = spaceroam.view().ms; for (let k = 0; k < 24; k++) { spaceroam.setWhen(t + k * 24e4); await w(); const e = spaceroam.bodyPos('earth'), i = spaceroam.bodyPos('iss'), s = spaceroam.bodyPos('sun'), a = [0, 1, 2].map((j) => i[j] - e[j]), b = [0, 1, 2].map((j) => s[j] - e[j]), d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b); if (d > 0.5) break; } }); // turn the clock until the ISS is over the day side
      if (s.tele) await page.evaluate((a) => spaceroam.teleport(...a), s.tele); else if (s.body) await page.evaluate((a) => spaceroam.flyTo(...a), [s.body, s.lat, s.lon, s.alt, s.pitch ?? -20, s.head ?? 0]);
      if (s.weather) { await frames(3); await page.evaluate((w) => spaceroam.setWeather(w, true), s.weather); } // the chosen weather applies to where the ship is now
      if (s.js) await page.evaluate(s.js);
      await settle(s);
      const png = await page.evaluate(() => spaceroam.capture()), file = path.join(out, s.name + '.png'); await blind(true); // the picture is taken: stop drawing, or the browser is too busy to photograph the menus
      if (s.ui) { // the browser cannot photograph a WebGPU canvas: lay the captured picture over it, under the buttons, then take the page
        await page.evaluate(async (u) => { const c = document.querySelector('canvas'), i = new Image(); i.src = u; i.id = 'shot'; i.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; await i.decode(); c.after(i); }, png);
        await page.screenshot({ path: file }); await page.evaluate(() => document.getElementById('shot').remove());
      } else fs.writeFileSync(file, Buffer.from(png.split(',')[1], 'base64'));
      const st = await page.evaluate(() => { const v = spaceroam.view(); return [v.id, v.lat.toFixed(2), v.lon.toFixed(2), Math.round(v.alt) + ' m', new Date(v.ms).toISOString().slice(0, 16), 'google ' + (spaceroam.g3d.vis ? spaceroam.g3d.tiles : 0), 'osm ' + (spaceroam.osm.vis ? spaceroam.osm.tiles : 0)].join(' '); });
      const mb = Object.entries(net).map(([h, v]) => [h, (v[1] - (before[h] || [0, 0])[1]) / 1e6]).filter((x) => x[1] > 0.05).map((x) => x[0] + ' ' + x[1].toFixed(1) + ' MB').join(', ');
      console.log(`[${id}] ${s.name} ${Math.round((Date.now() - t) / 1000)}s | ${st} | ${mb}`);
    } catch (e) { console.log(`[${id}] ${s.name} FAILED: ${e.message.split('\n')[0].slice(0, 200)}`); process.exitCode = 1; page = null; }
  }
  return errs;
}
(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined, n = Math.max(1, Math.min(+opt.jobs, queue.length)); // one browser per job: they do not share a GPU process
  const bs = await Promise.all(Array.from({ length: n }, () => chromium.launch({ proxy, args }))), errs = (await Promise.all(bs.map((b, i) => worker(i + 1, b)))).flat(); await Promise.all(bs.map((b) => b.close()));
  const u = [...new Set(errs)]; console.log(u.length ? `ERRORS ${errs.length}:\n  ` + u.slice(0, 8).join('\n  ') : 'no errors'); if (u.some((e) => /GPU error|WGSL|page:/.test(e))) process.exitCode = 1;
})();
