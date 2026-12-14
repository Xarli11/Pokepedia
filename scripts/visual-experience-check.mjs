// Browser checks of the visual experiences against a running build of the Worker.
// Not part of CI: it needs browsers and live PokeAPI data.
//
//   npm run build && npx wrangler pages dev dist --port 8802 --compatibility-flags nodejs_compat
//   npm i --no-save playwright        (or PLAYWRIGHT=/path/to/playwright/index.js)
//   BASE=http://localhost:8802 BASELINE=http://localhost:8801 node scripts/visual-experience-check.mjs
//
// BASELINE is optional: a second server running the build without the feature.
const imported = await import(process.env.PLAYWRIGHT ?? 'playwright');
const { chromium, firefox, webkit } = imported.default ?? imported;

const BASE = process.env.BASE ?? 'http://localhost:8802';
const BASELINE = process.env.BASELINE;
const ONLY = process.env.ONLY?.split(',');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(ok ? '✔' : '✘', name, detail);
};

const launch = { channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] };
const chrome = await chromium.launch(launch);

/** Chunk names of everything that only exists to draw in 3D. */
const THREE_CHUNK = /\/_astro\/(anim|kit|stage|portal|holographic|holoElemental|discovery|mountPresentation)\./;

async function open(path, o = {}) {
  const context = await (o.browser ?? chrome).newContext({
    viewport: { width: o.w ?? 1440, height: o.h ?? 900 },
    reducedMotion: o.reduced ? 'reduce' : 'no-preference',
    javaScriptEnabled: o.js ?? true,
    hasTouch: !!o.touch,
    colorScheme: o.theme ?? 'light',
  });
  await context.route(/googletagmanager|google-analytics/, (r) => r.abort());
  if (o.init) await context.addInitScript(o.init, o.arg);
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text()) && errors.push(m.text()));
  page.on('request', (r) => requests.push(r.url()));
  await context.addInitScript(() => {
    window.__draws = 0;
    const C = window.WebGL2RenderingContext;
    for (const fn of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const real = C?.prototype[fn];
      if (real) C.prototype[fn] = function (...a) { window.__draws++; return real.apply(this, a); };
    }
  });
  if (o.route) await context.route(...o.route);
  await page.goto((o.base ?? BASE) + path, { waitUntil: 'load' });
  await page.waitForTimeout(o.wait ?? 900);
  return { page, context, errors, requests, three: () => requests.filter((u) => THREE_CHUNK.test(u)), close: () => context.close() };
}

const state = (page) => page.evaluate(() => ({
  canvas: document.querySelectorAll('canvas').length,
  chamber: document.querySelector('.visual-chamber') ? getComputedStyle(document.querySelector('.visual-chamber')).display : 'absent',
  select: document.querySelector('#presentation-select')?.value,
  attribute: document.documentElement.getAttribute('data-presentation'),
  fallback: !!document.querySelector('[data-visual-frame][data-fallback]'),
  img: !!document.querySelector('#pokemon-image')?.naturalWidth,
}));
const drawsIn = async (page, ms = 700) => {
  const before = await page.evaluate(() => window.__draws);
  await page.waitForTimeout(ms);
  return (await page.evaluate(() => window.__draws)) - before;
};
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const choose = async (page, value) => { await page.selectOption('#presentation-select', value); await page.waitForTimeout(1500); };

const run = async (group, fn) => {
  if (ONLY && !ONLY.includes(group)) return;
  try { await fn(); } catch (e) { check(`${group}: la comprobación terminó`, false, e.message.split('\n')[0]); }
};

const PAGES = ['/es/', '/en/', '/es/pokemon/pikachu/', '/en/pokemon/eevee/', '/es/tipos/', '/es/movimientos/earthquake/', '/es/habilidades/', '/es/objetos/', '/es/comparar/charizard/venusaur/'];

await run('loading', async () => {
  const bad = [];
  for (const path of PAGES) {
    const v = await open(path, { wait: 1800 });
    if (v.three().length) bad.push(`${path}: ${v.three()[0]}`);
    if (v.errors.length) bad.push(`${path}: ${v.errors[0]}`);
    await v.close();
  }
  check('Ninguna página descarga 3D sin activación voluntaria (configuración por defecto)', !bad.length, bad.join(' | '));
});

await run('presentations', async () => {
  const v = await open('/es/pokemon/charizard/');
  let s = await state(v.page);
  check('Por defecto: cámara elemental, sin canvas, artwork real', s.select === 'elemental' && s.canvas === 0 && s.chamber === 'block' && s.img, JSON.stringify(s));
  for (const value of ['portal', 'holographic', 'holo-elemental']) {
    await choose(v.page, value);
    s = await state(v.page);
    const drawing = await drawsIn(v.page);
    check(`${value}: un solo canvas dibujando y la cámara apartada`, s.canvas === 1 && s.chamber === 'none' && drawing > 0 && !s.fallback && s.img, `${JSON.stringify(s)} draws=${drawing}`);
    await v.page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await v.page.waitForTimeout(500);
    const off = await drawsIn(v.page);
    check(`${value}: en pausa fuera del viewport`, off === 0, `draws=${off}`);
    await v.page.evaluate(() => scrollTo(0, 0));
  }
  await choose(v.page, 'original');
  s = await state(v.page);
  check('Original: sin canvas ni cámara', s.canvas === 0 && s.chamber === 'none' && s.img, JSON.stringify(s));
  check('Sin errores al cambiar de presentación', !v.errors.length, v.errors[0]);
  await v.close();
});

await run('persistence', async () => {
  const v = await open('/es/pokemon/bulbasaur/');
  await choose(v.page, 'holographic');
  await v.page.click('a[href="/es/pokemon/ivysaur/"]');
  await v.page.waitForURL(/ivysaur/);
  await v.page.waitForTimeout(1800);
  let s = await state(v.page);
  check('La preferencia 3D se mantiene al cambiar de Pokémon', s.select === 'holographic' && s.canvas === 1, JSON.stringify(s));
  await v.page.click('#lang-switch-btn');
  await v.page.waitForURL(/\/en\/pokemon\/ivysaur/);
  await v.page.waitForTimeout(1800);
  s = await state(v.page);
  check('La preferencia se mantiene al cambiar de idioma', s.select === 'holographic' && s.canvas === 1, JSON.stringify(s));
  // The breadcrumb: the persisted header keeps the previous language's links (pre-existing).
  await v.page.click('main a[href="/en/"]');
  await v.page.waitForURL(/\/en\/$/);
  await v.page.waitForTimeout(600);
  check('Al salir de la ficha no queda ningún canvas', (await v.page.evaluate(() => document.querySelectorAll('canvas').length)) === 0);
  await v.page.goBack();
  await v.page.waitForTimeout(1800);
  s = await state(v.page);
  check('Atrás restaura la escena', s.canvas === 1 && s.select === 'holographic', JSON.stringify(s));
  check('Sin errores durante la navegación', !v.errors.length, v.errors[0]);
  await v.close();

  const stored = await open('/es/', { init: () => localStorage.setItem('pokepedia_presentation', 'original') });
  await stored.page.evaluate(() => { document.querySelector('a[href="/es/pokemon/bulbasaur/"]').click(); });
  await stored.page.waitForURL(/bulbasaur/);
  await stored.page.waitForTimeout(800);
  s = await state(stored.page);
  check('Llegar a una ficha desde la home respeta «Original»', s.select === 'original' && s.chamber === 'none', JSON.stringify(s));
  await stored.close();
});

await run('robustness', async () => {
  let v = await open('/es/pokemon/pikachu/', { init: () => localStorage.setItem('pokepedia_presentation', '{corrupt') });
  let s = await state(v.page);
  check('Valor corrupto: presentación por defecto', s.select === 'elemental' && s.chamber === 'block' && !v.errors.length, JSON.stringify(s));
  await v.close();

  v = await open('/es/pokemon/pikachu/', { init: () => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }) });
  await choose(v.page, 'original');
  s = await state(v.page);
  // Other parts of the site read localStorage without a guard; only our own errors count here.
  const own = v.errors.filter((e) => !/localStorage|blocked/i.test(e));
  check('localStorage bloqueado: el selector sigue funcionando', s.attribute === 'original' && s.chamber === 'none' && !own.length, `${JSON.stringify(s)} ${own[0] ?? ''}`);
  await v.close();

  const noWebGL = () => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...a) { return type === 'webgl2' ? null : real.call(this, type, ...a); }; };
  v = await open('/es/pokemon/pikachu/', { init: noWebGL });
  await choose(v.page, 'portal');
  s = await state(v.page);
  check('Sin WebGL: cámara elemental, artwork y aviso', s.fallback && s.chamber === 'block' && s.img && s.canvas === 0 && !v.three().length && (await v.page.textContent('#presentation-status')).length > 0, JSON.stringify(s));
  await v.close();

  v = await open('/es/pokemon/pikachu/', { route: [/\/_astro\/portal\./, (r) => r.abort()] });
  await choose(v.page, 'portal');
  s = await state(v.page);
  check('Fallo al descargar la escena: respaldo sin errores', s.fallback && s.chamber === 'block' && s.canvas === 0 && s.img && !v.errors.length, `${JSON.stringify(s)} ${v.errors[0] ?? ''}`);
  await v.close();

  v = await open('/es/pokemon/pikachu/');
  await choose(v.page, 'portal');
  await v.page.evaluate(() => document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await v.page.waitForTimeout(600);
  s = await state(v.page);
  check('Contexto WebGL perdido: respaldo y canvas retirado', s.fallback && s.chamber === 'block' && s.canvas === 0, JSON.stringify(s));
  await v.close();

  v = await open('/es/pokemon/pikachu/', { reduced: true });
  const running = await v.page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('.visual-chamber,.visual-links')).length);
  check('Movimiento reducido: cámara y cadena sin animaciones', running === 0, `animaciones=${running}`);
  await choose(v.page, 'holo-elemental');
  const still = await drawsIn(v.page, 900);
  s = await state(v.page);
  check('Movimiento reducido: la escena 3D queda como imagen fija', s.canvas === 1 && still === 0, `draws=${still}`);
  await v.close();

  v = await open('/es/pokemon/eevee/', { js: false });
  const nojs = await v.page.evaluate(() => ({
    img: !!document.querySelector('#pokemon-image')?.naturalWidth,
    chamber: getComputedStyle(document.querySelector('.visual-chamber')).display,
    select: getComputedStyle(document.querySelector('.visual-select')).visibility,
    links: document.querySelectorAll('[data-evo-root] a[href^="/es/pokemon/"]').length,
  }));
  check('Sin JavaScript: artwork, cámara y cadena con enlaces; selector oculto', nojs.img && nojs.chamber === 'block' && nojs.select === 'hidden' && nojs.links >= 9, JSON.stringify(nojs));
  await v.close();

  v = await open('/es/pokemon/pikachu/');
  const shift = [];
  for (const value of ['portal', 'original', 'elemental']) {
    const before = await v.page.evaluate(() => JSON.stringify(document.querySelector('[data-visual-frame]').getBoundingClientRect()) + document.body.scrollHeight);
    await choose(v.page, value);
    const after = await v.page.evaluate(() => JSON.stringify(document.querySelector('[data-visual-frame]').getBoundingClientRect()) + document.body.scrollHeight);
    if (before !== after) shift.push(value);
  }
  check('Cambiar de presentación no mueve la ficha', !shift.length, shift.join());
  await v.close();
});

const dialog = (page) => page.evaluate(() => {
  const d = document.querySelector('.visual-dialog');
  if (!d) return null;
  const box = d.getBoundingClientRect();
  const buttons = [...d.querySelectorAll('.visual-actions .visual-btn')].filter((b) => !b.hidden).map((b) => b.getBoundingClientRect());
  const actions = d.querySelector('.visual-actions').getBoundingClientRect();
  const rows = [...new Set(buttons.map((b) => Math.round(b.top)))].map((top) => buttons.filter((b) => Math.round(b.top) === top));
  return {
    centred: Math.abs((box.left + box.right) / 2 - innerWidth / 2) < 1.5,
    rowsCentred: rows.every((r) => Math.abs((Math.min(...r.map((b) => b.left)) + Math.max(...r.map((b) => b.right))) / 2 - (actions.left + actions.right) / 2) < 1.5),
    touch: buttons.every((b) => b.height >= 44 && b.width >= 44),
    inside: box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight + 1,
    canvas: d.querySelectorAll('canvas').length,
    name: d.querySelector('.visual-name')?.textContent,
    types: [...d.querySelectorAll('.visual-types span')].map((e) => e.textContent),
    labels: [...d.querySelectorAll('.visual-actions .visual-btn')].filter((b) => !b.hidden).map((b) => b.textContent),
    href: d.querySelector('.visual-actions a')?.getAttribute('href'),
    img: d.querySelector('.visual-stage img')?.naturalWidth > 0,
  };
});
const done = (page) => page.waitForFunction(() => { const a = document.querySelector('.visual-dialog .visual-actions a'); return a && !a.hidden; }, null, { timeout: 25_000 });

await run('discovery', async () => {
  const ids = new Set();
  for (const lang of ['es', 'en']) {
    const v = await open(`/${lang}/`);
    await v.page.click('#random-pokemon-btn');
    await v.page.waitForSelector('.visual-dialog canvas', { timeout: 25_000 });
    const playing = await dialog(v.page);
    await done(v.page);
    let d = await dialog(v.page);
    const skip = lang === 'es' ? 'Saltar animación' : 'Skip animation';
    const labels = lang === 'es' ? ['Ver ficha', 'Repetir', 'Otro Pokémon'] : ['View page', 'Replay', 'Another Pokémon'];
    check(`${lang}: materialización completa con nombre, número, tipos y ficha`, d.canvas === 1 && d.name && d.types.length && d.href?.startsWith(`/${lang}/pokemon/`) && String(d.labels) === String(labels), JSON.stringify(d));
    check(`${lang}: botones centrados, ≥ 44 px, durante y después`, playing.labels[0] === skip && [playing, d].every((x) => x.centred && x.rowsCentred && x.touch && x.inside), JSON.stringify(playing));
    await v.page.click('.visual-dialog button:has-text("' + labels[1] + '")');
    await v.page.waitForTimeout(400);
    check(`${lang}: repetir vuelve a animar`, (await dialog(v.page)).labels[0] === skip && (await drawsIn(v.page, 300)) > 0);
    await v.page.click('.visual-dialog button:has-text("' + skip + '")');
    await done(v.page);
    check(`${lang}: el foco pasa a «${labels[0]}» al saltar`, await v.page.evaluate(() => document.activeElement?.matches('.visual-actions a')));
    for (let i = 0; i < 6; i++) {
      await v.page.click('.visual-dialog button:has-text("' + labels[2] + '")');
      await done(v.page).catch(async () => { await v.page.click('.visual-dialog button:has-text("' + skip + '")'); });
      if (i < 5) { const s = v.page.locator('.visual-dialog button:has-text("' + skip + '")'); if (await s.isVisible()) await s.click(); }
      d = await dialog(v.page);
      ids.add(d.href);
    }
    check(`${lang}: «otro Pokémon» repetido deja un único canvas`, d.canvas === 1 && (await v.page.evaluate(() => document.querySelectorAll('canvas').length)) === 1, `canvas=${d.canvas}`);
    await v.page.keyboard.press('Escape');
    await v.page.waitForTimeout(300);
    const after = await v.page.evaluate(() => ({ dialog: !!document.querySelector('.visual-dialog'), canvas: document.querySelectorAll('canvas').length, focus: document.activeElement?.id }));
    check(`${lang}: Escape cierra, libera y devuelve el foco al dado`, !after.dialog && after.canvas === 0 && after.focus === 'random-pokemon-btn', JSON.stringify(after));

    await v.page.click('#random-pokemon-btn');
    await done(v.page).catch(() => {});
    await done(v.page);
    const target = (await dialog(v.page)).href;
    await v.page.click('.visual-dialog .visual-actions a');
    await v.page.waitForURL((u) => u.pathname === target, { timeout: 25_000 });
    await v.page.waitForTimeout(800);
    check(`${lang}: «ver ficha» navega a la ficha y cierra el diálogo`, (await v.page.locator('.visual-dialog').count()) === 0 && (await v.page.locator('#pokemon-image').count()) === 1, target);
    check(`${lang}: descubrimiento sin errores`, !v.errors.length, v.errors[0]);
    const api = v.requests.filter((u) => u.startsWith('https://pokeapi.co/api/v2/pokemon-species'));
    check(`${lang}: el diálogo no pide especies a PokeAPI`, api.length === 0, api[0]);
    await v.close();
  }
  check('El sorteo no usa una lista fija', ids.size >= 8, `${ids.size} distintos de 12`);

  for (const [w, h] of [[320, 568], [360, 740], [390, 844], [430, 932], [844, 390]]) {
    const v = await open('/es/', { w, h, touch: true });
    const trigger = w >= 768 ? '#random-pokemon-btn' : '#global-search-trigger';
    await v.page.tap(trigger);
    if (w < 768) { await v.page.waitForTimeout(500); await v.page.tap('#discover-mobile-btn'); }
    await done(v.page);
    const d = await dialog(v.page);
    check(`${w}×${h}: acceso ${w >= 768 ? 'por el dado' : 'por la búsqueda'} y diálogo dentro de la pantalla`, d.centred && d.rowsCentred && d.touch && (d.inside || h < 500) && (await overflow(v.page)) === 0, JSON.stringify(d));
    await v.page.tap('.visual-close');
    await v.page.waitForTimeout(400);
    check(`${w}×${h}: cerrar devuelve el foco`, await v.page.evaluate((id) => document.activeElement?.id === id.slice(1), trigger));
    await v.close();
  }

  let v = await open('/es/', { reduced: true });
  await v.page.click('#random-pokemon-btn');
  await done(v.page);
  await v.page.waitForTimeout(600);
  let d = await dialog(v.page);
  check('Movimiento reducido: resultado estático, sin 3D, con ficha y «otro»', d.canvas === 0 && d.img && !v.three().length && String(d.labels) === 'Ver ficha,Otro Pokémon', JSON.stringify(d));
  await v.close();

  v = await open('/es/', { route: [/\/_astro\/discovery\./, (r) => r.abort()] });
  await v.page.click('#random-pokemon-btn');
  await done(v.page);
  await v.page.waitForFunction(() => document.querySelector('.visual-stage img')?.naturalWidth > 0, null, { timeout: 25_000 });
  d = await dialog(v.page);
  check('Fallo de la escena: resultado estático y utilizable', d.canvas === 0 && d.img && !!d.href && !v.errors.length, JSON.stringify(d));
  await v.close();

  v = await open('/es/', { route: [/\/_astro\/dialog\./, (r) => r.abort()] });
  await v.page.click('#random-pokemon-btn');
  await v.page.waitForURL(/\/es\/pokemon\//, { timeout: 25_000 });
  check('Fallo del diálogo: el dado salta directamente a una ficha', true, v.page.url().replace(BASE, ''));
  await v.close();

  v = await open('/es/', { route: ['https://pokeapi.co/api/v2/pokemon/*', (r) => r.abort()] });
  await v.page.click('#random-pokemon-btn');
  await v.page.waitForTimeout(1500);
  const failed = await dialog(v.page);
  check('Fallo de PokeAPI: mensaje y reintento', String(failed.labels) === 'Otro Pokémon', JSON.stringify(failed.labels));
  await v.close();
});

const CHAINS = { bulbasaur: 3, charmander: 3, eevee: 9, tyrogue: 4, ralts: 4, wurmple: 5, tauros: 1, milotic: 2, alcremie: 2, shedinja: 3 };

await run('evolution', async () => {
  const bad = [];
  for (const [name, size] of Object.entries(CHAINS)) {
    for (const w of [320, 1440]) {
      const v = await open(`/es/pokemon/${name}/`, { w });
      // The connections load as the chain comes near.
      await v.page.locator('[data-evo-root]').scrollIntoViewIfNeeded();
      await v.page.waitForTimeout(600);
      const r = await v.page.evaluate(() => {
        const root = document.querySelector('[data-evo-root]');
        const nodes = [...root.querySelectorAll('[data-evo-node]')];
        const box = root.getBoundingClientRect();
        const paths = [...root.querySelectorAll('.visual-links path')];
        return {
          nodes: nodes.length,
          links: root.querySelectorAll('.visual-links path.visual-flow').length,
          outside: paths.some((p) => { const b = p.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1; }),
          anchors: nodes.every((n) => n.closest('a')?.getAttribute('href')?.startsWith('/es/pokemon/')),
        };
      });
      if (r.nodes !== size || r.links !== size - 1 || r.outside || !r.anchors || (await overflow(v.page)) > 0 || v.errors.length) bad.push(`${name}@${w}: ${JSON.stringify(r)} ${v.errors[0] ?? ''}`);
      await v.close();
    }
  }
  check('Cadenas evolutivas: nodos, conexiones, enlaces y sin overflow a 320 y 1440 px', !bad.length, bad.join(' | '));
  const v = await open('/es/pokemon/eevee/');
  await v.page.locator('[data-evo-root]').scrollIntoViewIfNeeded();
  await v.page.waitForSelector('[data-evo-root] .visual-links');
  await v.page.focus('[data-evo-root] a[href="/es/pokemon/vaporeon/"]');
  const faded = await v.page.locator('[data-evo-root] .visual-faded').count();
  check('Foco de teclado en una rama atenúa las demás', faded === 7, `atenuados=${faded}`);
  await v.close();
});

const EXTRA = ['charizard-mega-x', 'vulpix-alola', 'tauros-paldea-aqua-breed', 'giratina-origin', 'crabominable', 'urshifu-rapid-strike-gmax', 'mimikyu'];
const WIDTHS = [[320, 568], [360, 740], [375, 812], [390, 844], [414, 896], [430, 932], [768, 1024], [1024, 768], [1440, 900], [1920, 1080], [568, 320], [844, 390]];

await run('responsive', async () => {
  const bad = [];
  let visits = 0;
  for (const theme of ['light', 'dark']) {
    for (const [w, h] of WIDTHS) {
      for (const path of ['/es/', '/es/pokemon/eevee/', '/es/pokemon/urshifu-rapid-strike-gmax/', '/en/pokemon/tauros-paldea-aqua-breed/']) {
        const v = await open(path, { w, h, theme, wait: 500 });
        visits++;
        const extra = await overflow(v.page);
        let base = 0;
        if (extra > 0 && BASELINE) { const b = await open(path, { w, h, theme, base: BASELINE, wait: 500 }); base = await overflow(b.page); await b.close(); }
        if (extra > base) bad.push(`${path}@${w}×${h} ${theme}: +${extra - base}px`);
        await v.close();
      }
    }
  }
  check('Sin overflow horizontal añadido (320–1920, apaisado, ambos temas)', !bad.length, `${visits} visitas ${bad.slice(0, 5).join(' | ')}`);

  const forms = [];
  for (const name of EXTRA) {
    const v = await open(`/es/pokemon/${name}/`, { w: 390 });
    const s = await state(v.page);
    const r = await v.page.evaluate(() => ({ types: document.querySelector('[data-visual-frame]')?.dataset.types, shapes: document.querySelectorAll('.visual-chamber span').length }));
    await choose(v.page, 'holo-elemental');
    const t = await state(v.page);
    if (!(s.chamber === 'block' && r.shapes > 0 && t.canvas === 1 && !v.errors.length)) forms.push(`${name}: ${JSON.stringify({ s, r, t })} ${v.errors[0] ?? ''}`);
    await v.close();
  }
  check('Formas, variantes regionales, megas y nombres largos', !forms.length, forms.join(' | '));
});

await run('resources', async () => {
  const v = await open('/es/pokemon/bulbasaur/', { init: () => localStorage.setItem('pokepedia_presentation', 'portal'), wait: 1800 });
  const cdp = await v.context.newCDPSession(v.page);
  await cdp.send('Performance.enable');
  const measure = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    return { heap: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, canvas: await v.page.evaluate(() => document.querySelectorAll('canvas').length) };
  };
  const rounds = [];
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < 5; i++) {
      for (const to of ['ivysaur', 'bulbasaur']) {
        await v.page.click(`[data-evo-root] a[href="/es/pokemon/${to}/"]`);
        await v.page.waitForURL(new RegExp(`/${to}/`));
        await v.page.waitForTimeout(700);
      }
    }
    rounds.push(await measure());
  }
  const [first, last] = [rounds[0], rounds.at(-1)];
  check('40 navegaciones con escena 3D: un canvas y sin crecimiento sostenido', rounds.every((r) => r.canvas === 1) && last.heap - first.heap < 4 && last.listeners - first.listeners < 20, JSON.stringify(rounds));
  for (let i = 0; i < 30; i++) await v.page.selectOption('#presentation-select', ['portal', 'holographic', 'holo-elemental'][i % 3]);
  await v.page.waitForTimeout(2000);
  const spam = await measure();
  check('30 cambios rápidos: queda un solo canvas', spam.canvas === 1 && !v.errors.some((e) => /WebGL|context/i.test(e)), `${JSON.stringify(spam)} ${v.errors[0] ?? ''}`);
  await v.close();
});

if (BASELINE) await run('seo', async () => {
  const facts = async (base, path) => {
    const response = await fetch(base + path, { redirect: 'manual' });
    const v = await open(path, { base, js: false, wait: 200 });
    const data = await v.page.evaluate(() => {
      const main = document.querySelector('main')?.cloneNode(true);
      main?.querySelectorAll('.visual-select, .visual-chamber, script, style').forEach((n) => n.remove());
      const all = (s, f) => [...document.querySelectorAll(s)].map(f);
      return {
        title: document.title,
        metas: all('meta[name], meta[property]', (m) => `${m.getAttribute('name') ?? m.getAttribute('property')}=${m.content}`).filter((m) => !m.startsWith('generator')),
        links: all('link[rel="canonical"], link[rel="alternate"]', (l) => `${l.rel} ${l.hreflang} ${l.href}`),
        jsonld: all('script[type="application/ld+json"]', (s) => s.textContent.replace(/\s+/g, '')),
        anchors: all('main a[href]', (a) => a.getAttribute('href')),
        images: all('main img', (i) => `${i.getAttribute('src')} ${i.alt}`),
        text: main?.textContent.replace(/\s+/g, ' ').trim(),
      };
    });
    await v.close();
    return { status: response.status, location: response.headers.get('location'), ...data };
  };
  const paths = [...PAGES, '/en/pokemon/charizard/', '/es/pokemon/charizard-mega-x/', '/es/pokemon/6/', '/es/pokemon/nope/', '/es/generacion/1/'];
  const bad = [];
  for (const path of paths) {
    const [a, b] = [await facts(BASELINE, path), await facts(BASE, path)];
    for (const key of Object.keys(a)) if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) bad.push(`${path} ${key}: ${JSON.stringify(a[key]).slice(0, 80)} ≠ ${JSON.stringify(b[key]).slice(0, 80)}`);
  }
  check('SEO y contenido SSR idénticos a la línea base (estado, título, metas, canonical, hreflang, JSON-LD, enlaces, imágenes, texto)', !bad.length, `${paths.length} rutas ${bad.slice(0, 4).join(' | ')}`);
  const sitemap = async (base) => (await (await fetch(`${base}/sitemap.xml`)).text()).replaceAll(base, '');
  const [a, b] = [await sitemap(BASELINE), await sitemap(BASE)];
  check('Sitemap idéntico', a === b && a.length > 1000, `${a.length} / ${b.length} bytes`);
});

await run('site', async () => {
  const v = await open('/es/');
  await v.page.fill('#pokedex-search', 'char');
  await v.page.waitForTimeout(300);
  const visible = await v.page.locator('.pokemon-card:visible').count();
  await v.page.fill('#pokedex-search', '');
  await v.page.selectOption('#type-filter', 'water');
  const water = await v.page.locator('.pokemon-card:visible').count();
  await v.page.selectOption('#type-filter', 'all');
  check('Filtros de la home', visible >= 3 && water > 10 && water < 100, `char=${visible} agua=${water}`);
  await v.page.click('.pokemon-card[data-name="bulbasaur"] .fav-btn');
  await v.page.click('#theme-switch');
  check('Favoritos y tema', await v.page.evaluate(() => localStorage.getItem('pokepedia_favorites')?.includes('bulbasaur') && document.documentElement.classList.contains('dark')));
  await v.page.click('#global-search-trigger');
  await v.page.fill('#global-search-input', 'terremoto');
  await v.page.waitForSelector('#global-search-results a[href="/es/movimientos/earthquake/"]');
  check('Búsqueda global', true);
  await v.page.keyboard.press('Escape');
  await v.page.waitForTimeout(400);
  await v.page.click('.gen-pill[data-gen="gen2"]');
  await v.page.waitForURL(/gen=gen2/);
  await v.page.waitForTimeout(800);
  check('Cambio de generación', (await v.page.locator('.pokemon-card[data-name="chikorita"]').count()) === 1);
  await v.close();

  const p = await open('/es/pokemon/charizard/');
  await p.page.click('#shiny-toggle');
  await p.page.waitForTimeout(800);
  check('Shiny sigue cambiando el artwork', await p.page.evaluate(() => document.querySelector('#pokemon-image').src.includes('/shiny/') && document.querySelectorAll('#pokemon-image').length === 1));
  await p.page.click('.fav-btn');
  check('Favorito desde la ficha', await p.page.evaluate(() => localStorage.getItem('pokepedia_favorites').includes('charizard')));
  check('Tabla de movimientos presente', (await p.page.locator('table tbody tr').count()) > 10);
  await p.page.focus('#presentation-select');
  await p.page.keyboard.press('Tab');
  check('El selector no atrapa el foco', await p.page.evaluate(() => document.activeElement?.id !== 'presentation-select'));
  await p.close();
});

await run('browsers', async () => {
  for (const [name, type] of [['webkit', webkit], ['firefox', firefox]]) {
    let browser;
    try { browser = await type.launch(); } catch (e) { console.log('—', `${name}: NO PROBADO (${e.message.split('\n')[0]})`); continue; }
    const v = await open('/es/pokemon/charizard/', { browser });
    await choose(v.page, 'holo-elemental');
    const s = await state(v.page);
    await choose(v.page, 'elemental');
    await v.page.click('#random-pokemon-btn');
    await done(v.page);
    const d = await dialog(v.page);
    check(`${name} ${browser.version()}: presentaciones, cadena y descubrimiento`, (s.canvas === 1 || s.fallback) && d.centred && d.rowsCentred && !v.errors.length && (await overflow(v.page)) === 0, `${s.fallback ? 'sin WebGL: respaldo' : '3D'} ${v.errors[0] ?? ''}`);
    await v.close();
    await browser.close();
  }
});

await chrome.close();
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} comprobaciones superadas`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
