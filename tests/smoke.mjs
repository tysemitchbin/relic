// Boots the real page in ?demo mode and checks the things that have actually
// broken before. No backend or Mapbox account needed.
//
//   npm i --no-save playwright && npx playwright install chromium
//   node tests/smoke.mjs
//
// OFFLINE_DIR=<dir with node_modules/{mapbox-gl,@supabase/supabase-js}> serves
// the two CDN scripts from disk instead.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname);
  try {
    const body = await readFile(join(ROOT, path === '/' ? 'index.html' : path));
    res.writeHead(200, { 'content-type': TYPES[extname(path === '/' ? '.html' : path)] || 'text/html' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const URL_ = `http://127.0.0.1:${server.address().port}/?demo`;

const failures = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };
const browser = await chromium.launch();

async function open(viewport, mobile) {
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const off = process.env.OFFLINE_DIR;
  if (off) await ctx.route(/^https:/, r => {
    const u = r.request().url(), nm = join(off, 'node_modules');
    if (u.includes('mapbox-gl.css')) return r.fulfill({ path: join(nm, 'mapbox-gl/dist/mapbox-gl.css') });
    if (u.includes('mapbox-gl.js')) return r.fulfill({ path: join(nm, 'mapbox-gl/dist/mapbox-gl.js') });
    if (u.includes('supabase-js')) return r.fulfill({ path: join(nm, '@supabase/supabase-js/dist/umd/supabase.js'), headers: { 'access-control-allow-origin': '*' } });
    return r.abort();
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(URL_);
  await page.waitForFunction(() => typeof db !== 'undefined' && Object.keys(db).length > 0
    && getComputedStyle(document.getElementById('loading')).opacity === '0' || document.getElementById('loading')?.style.display === 'none', null, { timeout: 20000 });
  return page;
}

for (const [name, vp, mobile] of [['desktop', { width: 1360, height: 850 }, false], ['phone', { width: 390, height: 844 }, true]]) {
  const page = await open(vp, mobile);
  for (const view of ['map', 'feed', 'activities', 'profile', 'people', 'settings', 'places', 'relic-suggest']) {
    const r = await page.evaluate(async v => {
      switchView(v); await new Promise(r => setTimeout(r, 250));
      const w = innerWidth;
      // Controls cut off by the screen edge (map markers and scrollers excluded).
      const cut = [...document.querySelectorAll('.view.active button, header button')].filter(e => {
        const b = e.getBoundingClientRect();
        return b.width && getComputedStyle(e).visibility !== 'hidden' && b.left < w && b.right > w + 1 && !e.closest('.seg, .filter-chips, .mapboxgl-marker');
      }).map(e => e.textContent.trim().slice(0, 30) || e.id);
      return { shown: document.getElementById(v + '-view').offsetHeight > 0, cut, wide: document.documentElement.scrollWidth > w };
    }, view);
    check(r.shown && !r.wide && !r.cut.length, `${name}: ${view} fits the screen${r.cut.length ? ' — cut off: ' + r.cut.join(', ') : ''}`);
  }
  const drawers = await page.evaluate(() => ['notif-drawer', 'filter-drawer'].map(id => getComputedStyle(document.getElementById(id)).visibility));
  check(drawers.every(v => v === 'hidden'), `${name}: closed drawers are hidden`);
  check(!page.errors.length, `${name}: no script errors${page.errors.length ? ' — ' + page.errors[0] : ''}`);
  await page.context().close();
}

const page = await open({ width: 1360, height: 850 }, false);

// Going public must hide where you live unless you've said otherwise.
const radius = await page.evaluate(() => {
  const m = getMoments().find(m => !m.isPublic); m.privacyRadiusM = 0;
  showDetail(m.id);
  document.querySelectorAll('#d-visibility .visibility-btn')[1].click();
  return [m.isPublic, m.privacyRadiusM];
});
check(radius[0] === true && radius[1] === 500, 'making an activity public hides the first and last 500 m');

await browser.close(); server.close();
if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
