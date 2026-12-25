#!/usr/bin/env node
// Opens every panel of SpaceTrotter like a player would, takes a picture of each and measures what is hard to tap or read. See ../SKILL.md
// node menus.cjs <address> <outdir> [--screens cover,open] [--only find,menu]
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const pos = [], opt = { screens: 'cover,open,coverside,phone,pc', only: '' };
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) opt[a.slice(2)] = process.argv[++i]; else pos.push(a); }
if (pos.length < 2) { console.log('usage: menus.cjs <address> <outdir> [--screens cover,open,coverside,phone,pc,laptop] [--only find,menu]'); process.exit(1); }
const [url, out] = pos, only = opt.only ? opt.only.split(',') : null; fs.mkdirSync(out, { recursive: true });
const S = { cover: [411, 820, 1], open: [859, 820, 1], side: [954, 740, 1], coverside: [960, 331, 1], phone: [360, 640, 1], pc: [1440, 780, 0], laptop: [1280, 600, 0] }; // width, height without the browser bars, touch. cover, open, side, coverside = Galaxy Z Fold 8 Ultra
const args = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface'];

const measure = () => { // runs in the page: buttons that are too small, covered or outside the screen, and text below 11 points
  const VW = innerWidth, VH = innerHeight, r = { small: [], covered: [], outside: [], tiny: [] };
  const label = (e) => ((e.dataset && e.dataset.tut) || e.title || (e.innerText || '').replace(/\s+/g, ' ').trim() || e.tagName).slice(0, 26);
  for (const e of document.querySelectorAll('#root *')) {
    const c = getComputedStyle(e), b = e.getBoundingClientRect(); if (c.visibility === 'hidden' || c.display === 'none' || !b.width || !b.height) continue;
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(c.fontSize) < 11) r.tiny.push(`${c.fontSize} ${e.textContent.trim().slice(0, 18)}`);
    if (c.cursor !== 'pointer' || c.pointerEvents === 'none') continue; if (e.parentElement && getComputedStyle(e.parentElement).cursor === 'pointer' && !e.title) continue; // the inside of a button
    let p = e.parentElement, seen = true; while (p && p.id !== 'root') { if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowY)) { const q = p.getBoundingClientRect(); if (b.bottom <= q.top + 4 || b.top >= q.bottom - 4) seen = false; } p = p.parentElement; } if (!seen) continue; // scrolled away
    const edge = e.classList.contains('hit') ? 20 : 0; if (Math.min(b.width, b.height) + edge < 40) r.small.push(`${label(e)} ${Math.round(b.width)}x${Math.round(b.height)}`); // class hit = 10 points of invisible edge on every side
    if (b.left < -1 || b.top < -1 || b.right > VW + 1 || b.bottom > VH + 1) r.outside.push(`${label(e)} [${[b.left, b.top, b.right, b.bottom].map(Math.round)}]`);
    const h = document.elementFromPoint(Math.min(VW - 1, Math.max(0, b.left + b.width / 2)), Math.min(VH - 1, Math.max(0, b.top + b.height / 2)));
    if (h && h !== e && !e.contains(h) && !h.contains(e) && h.tagName !== 'CANVAS' && h.id !== 'shot') r.covered.push(`${label(e)} by ${label(h)}`); }
  if (navigator.maxTouchPoints) { const h = document.elementFromPoint(95, VH - 104); if (h && h.tagName !== 'CANVAS' && h.id !== 'root') r.covered.push(`the stick by ${label(h)}`); } // the middle of the stick, drawn in the canvas
  return r; };

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined, br = await chromium.launch({ proxy, args });
  for (const name of opt.screens.split(',')) { const [w, h, t] = S[name], R = {}, errs = [];
    const ctx = await br.newContext({ viewport: { width: w, height: h }, isMobile: !!t, hasTouch: !!t }), page = await ctx.newPage(); page.setDefaultTimeout(12000); page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => { localStorage.setItem('spacetrotter.datanote', '1'); const P = window.GPURenderPassEncoder && GPURenderPassEncoder.prototype; if (P) { const d = P.draw; P.draw = function (...a) { if (!window.__blind) d.apply(this, a); }; } window.__blind = true; // no drawing = many frames a second
      const A = window.GPUAdapter && GPUAdapter.prototype, rd = A && A.requestDevice; if (A) A.requestDevice = async function (...a) { return (window.__dev = await rd.apply(this, a)); };
      const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf(function tick(t) { if (window.__busy) return raf(tick); f(t); if (window.__dev) { window.__busy = true; const go = () => { window.__busy = false; }; window.__dev.queue.onSubmittedWorkDone().then(go, go); } }); }); // a frame waits for the one before, otherwise thousands pile up and every picture takes a minute
    await page.goto(url + '?headless&nog3d'); await page.waitForFunction(() => window.spaceroam, null, { timeout: 90000 });
    const frames = async (n) => { const f = await page.evaluate(() => spaceroam.frame); await page.waitForFunction((x) => spaceroam.frame >= x, f + n, { timeout: 200000, polling: 100 }); }, wait = (ms) => page.waitForTimeout(ms), js = (f, a) => page.evaluate(f, a), esc = () => page.keyboard.press('Escape');
    await js(() => spaceroam.switchStarSystem('sol')); await frames(3); await js(() => spaceroam.setDate('2026-06-20T13:00:00Z')); await frames(3); await js(() => spaceroam.flyTo('earth', 42, 12, 330000, -28, 350)); await frames(30); await wait(9000);
    const hit = async (s) => { const l = typeof s === 'string' ? page.locator(`[data-tut="${s}"]`).first() : s; if (t) await l.tap(); else await l.click(); await wait(350); }, txt = (s) => page.getByText(s).first(), type = async (s) => { await hit('find'); await page.locator('[data-tut="find-input"]').fill(s); await wait(400); };
    const back = async () => { await js(() => { const o = document.getElementById('shot'); if (o) o.remove(); window.__blind = false; }); await frames(2); const png = await js(() => spaceroam.capture()); await js(async (u) => { window.__blind = true; const c = document.querySelector('canvas'), i = new Image(); i.src = u; i.id = 'shot'; i.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; await i.decode(); c.after(i); }, png); }; // a page screenshot shows the game black: lay a real picture of it under the menus
    const step = async (n, open, close, draw) => { if (only && !only.some((o) => n.includes(o))) return; try { await open(); if (draw) await back(); await page.screenshot({ path: path.join(out, `${name}_${n}.png`), timeout: 60000 }); R[n] = await js(measure); } catch (e) { R[n] = { FAILED: e.message.split('\n')[0].slice(0, 160) }; } try { await (close || esc)(); await wait(200); } catch (e) { R[n].CLOSE = e.message.split('\n')[0].slice(0, 160); } };
    await back(); await step('main', async () => {});
    await step('target', () => hit('target')); await step('tours', () => hit('tours')); await step('find', () => hit('find')); await step('find_mars', () => type('mars'));
    await step('menu', () => hit('menu')); await step('menu_more', async () => { await hit('menu'); await hit(txt('MORE')); await txt('Run benchmark').scrollIntoViewIfNeeded(); });
    await step('clock', async () => { await hit('clock'); await hit(txt('CHANGE DATE')); }); await step('weather', () => hit('weather'));
    await step('controls', async () => { await hit('menu'); await hit(txt(/^Controls/)); }); await step('passport', async () => { await hit('menu'); await hit(txt('Explorer passport')); }); await step('credits', async () => { await hit('menu'); await hit(txt('Data & credits')); });
    await step('about', async () => { await hit('target'); await hit(page.locator('[data-tut="body-mars"] [title="About"]')); }); await step('place', async () => { await type('matterhorn'); await hit(page.locator('[title="About"]').first()); });
    await step('map', async () => { await hit('map'); await wait(900); }, async () => {}, true); await step('map_card', async () => { await js(() => spaceroam.mapSelect('jupiter')); await wait(400); }, async () => {}); await step('galaxy', async () => { await hit('galaxy'); await wait(1800); }, esc, true);
    await step('tour', async () => { await js(() => spaceroam.tourStart(0)); await wait(2500); }, async () => {}, true); await step('tour_there', async () => { await js(() => spaceroam.ui.tour || spaceroam.tourStart(0)); await page.waitForFunction(() => spaceroam.ui.tour.arrived, null, { timeout: 60000, polling: 200 }); await wait(300); }, () => js(() => spaceroam.tourStop()), true); await step('sky', async () => { await js(() => spaceroam.skyTrip(3)); await wait(1500); }, () => js(() => spaceroam.flyTo('earth', 42, 12, 330000, -28, 350)), true);
    await step('card', async () => { await back(); await js(() => spaceroam.setTarget('saturn')); await txt(/^ABOUT/).waitFor({ timeout: 6000 }); }); // it hides by itself after 9 s, so the picture of the game comes first
    fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify({ steps: R, errs }, null, 1));
    const bad = Object.entries(R).flatMap(([n, r]) => [...(r.FAILED ? [`${n}: FAILED ${r.FAILED}`] : []), ...(r.CLOSE ? [`${n}: does not close`] : []), ...(/^(main|tour|tour_there|sky|card)$/.test(n) ? (r.covered || []).map((x) => `${n}: COVERED: ${x}`) : []), ...(r.outside || []).map((x) => `${n}: outside the screen: ${x}`), ...(r.small || []).map((x) => `${n}: small: ${x}`), ...(r.tiny || []).map((x) => `${n}: tiny text: ${x}`)]);
    console.log(`== ${name} ${w}x${h}: ${Object.keys(R).length} panels, ${errs.length ? 'ERRORS ' + errs.slice(0, 3).join(' / ') : 'no errors'}`); for (const b of [...new Set(bad)].slice(0, 40)) console.log('  ' + b); await ctx.close(); }
  await br.close();
})().catch((e) => { console.log('FAILED ' + e.message.split('\n')[0]); process.exit(1); });
