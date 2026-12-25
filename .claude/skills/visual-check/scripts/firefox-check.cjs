#!/usr/bin/env node
// Would Firefox accept the shaders? It reads shader text with its own program (naga), which refuses some things that Chrome allows.
// node firefox-check.cjs <address of the running game>      (the first run installs the Python package "wgpu" in a temporary folder)
const { chromium } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const url = process.argv[2]; if (!url) { console.log('usage: firefox-check.cjs <address>'); process.exit(1); }
const dir = path.join(os.tmpdir(), 'spacetrotter-naga'), py = path.join(dir, 'v/bin/python'); fs.mkdirSync(dir, { recursive: true });
const CHECK = `import sys, wgpu
d = wgpu.gpu.request_adapter_sync(power_preference='high-performance').request_device_sync(); bad = 0
for f in sys.argv[1:]:
    try: d.create_shader_module(code=open(f).read()); print('fine:', f)
    except Exception as e: bad = 1; print('PROBLEM in', f, '\\n', str(e)[:2000])
sys.exit(bad)`;
(async () => {
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface'] });
  const p = await (await b.newContext({ viewport: { width: 160, height: 90 } })).newPage();
  await p.addInitScript(() => { window.__sh = []; const P = GPUDevice.prototype, c = P.createShaderModule; P.createShaderModule = function (d) { __sh.push(d.code); return c.call(this, d); }; GPURenderPassEncoder.prototype.draw = function () {}; });
  await p.goto(url + (url.includes('?') ? '&' : '?') + 'headless&nog3d'); await p.waitForFunction(() => window.spaceroam, null, { timeout: 60000 });
  const files = (await p.evaluate(() => __sh)).map((s, i) => { const f = path.join(dir, i + '.wgsl'); fs.writeFileSync(f, s); return f; }); await b.close();
  if (!fs.existsSync(py)) { execFileSync('python3', ['-m', 'venv', path.join(dir, 'v')]); execFileSync(py, ['-m', 'pip', '-q', '--disable-pip-version-check', 'install', 'wgpu']); }
  const vk = path.join(path.dirname(fs.realpathSync(chromium.executablePath())), 'vk_swiftshader_icd.json'), env = { ...process.env }; if (fs.existsSync(vk)) env.VK_ICD_FILENAMES = vk; // no graphics card: use the one inside the browser
  try { console.log(execFileSync(py, ['-I', '-c', CHECK, ...files], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch (e) { console.log(String(e.stdout || e.message).trim()); process.exitCode = 1; }
})();
