#!/usr/bin/env node
// Pictures of single tutorial steps, each from a fresh start (quicker than playing it all): node tutorial-steps.cjs <address> <outdir> <screen> <step,step,...>. Steps are numbered as on the screen, 1 to 19. See ../SKILL.md
const { chromium } = require('playwright'), fs = require('fs'); const [url, out, name, list] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const args = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface'], S = { cover: [411, 820, 1], open: [859, 820, 1], coverside: [960, 331, 1], phone: [360, 640, 1], pc: [1440, 780, 0] };
(async () => { const br = await chromium.launch({ args }), [w, h, t] = S[name], ctx = await br.newContext({ viewport: { width: w, height: h }, isMobile: !!t, hasTouch: !!t });
  const first = { 4: 'target', 8: 'find', 14: 'tours', 17: 'menu' }; // these steps talk about an open panel: start one step earlier and tap the button like a player
  for (const n of list.split(',')) { const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('ERR', e.message));
    await page.addInitScript(() => { const P = window.GPURenderPassEncoder && GPURenderPassEncoder.prototype; if (P) for (const n of ['draw', 'drawIndexed']) P[n] = function () {}; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf(function tick(t) { if (window.__hold) return raf(tick); f(t); }); });
    try { await page.goto(url + '?headless&nog3d&nopics&tutorial&tutstep=' + (n - (first[n] ? 1 : 0)), { timeout: 30000 }); await page.waitForFunction(() => window.spaceroam && [...document.querySelectorAll('span')].some((x) => /^\d+ \/ \d+$/.test(x.textContent.trim())), null, { timeout: 30000 }); await page.waitForTimeout(500); if (first[n]) { const l = page.locator(`[data-tut="${first[n]}"]`).first(); if (t) await l.tap({ timeout: 15000 }); else await l.click({ timeout: 15000 }); } await page.waitForTimeout(900);
      await page.evaluate(() => { window.__hold = true; document.querySelector('canvas').style.visibility = 'hidden'; }); await page.waitForTimeout(150);
      const lab = await page.evaluate(() => { const e = [...document.querySelectorAll('span')].find((x) => /^\d+ \/ \d+$/.test(x.textContent.trim())); return e.textContent.trim() + ' ' + e.previousSibling.textContent; });
      await page.screenshot({ path: `${out}/${name}_step${n.padStart(2, '0')}.png`, timeout: 15000 }); console.log('ok', n, lab); } catch (e) { console.log('no picture', n, e.message.split('\n')[0].slice(0, 120)); }
    await page.close().catch(() => {}); }
  await Promise.race([br.close(), new Promise((r) => setTimeout(r, 3000))]); process.exit(0); })();
