// node --test scripts/monitor/probe.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CHECKS, classify, localVerdict, globalVerdict, toResults, advance, record, rotate, history, summarize, withLock, stateOf, retryIfBlind, minutesSinceMeasured, discardBrokenProbes, globalping, availabilityOf } from './probe.mjs';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'mon-'));
const pikachu = CHECKS[0];
const good = '<title>Pikachu | Pokepedia</title><link rel="canonical" href="https://pokepedia.app/es/pokemon/pikachu/">';
const answer = (extra) => ({ finished: true, status: 200, body: good, ...extra });

test('a response is only ok when it carries the expected content', () => {
  const is = (extra, expected, host = 'pokepedia.app') => assert.equal(classify(answer(extra), pikachu, host), expected);
  is({}, 'ok');
  is({ finished: false, status: undefined }, 'unreachable');
  is({ status: 403, mitigated: 'challenge' }, 'challenge');
  is({ mitigated: 'challenge' }, 'challenge');
  is({ status: 301 }, 'redirect');
  is({ status: 503 }, 'http-error');
  is({ body: '<title>500 · Error interno | Pokepedia.app</title>' }, 'bad-content');
  is({ body: '<title>Parking</title>' }, 'bad-content');
  is({ body: good.replace('/es/pokemon/pikachu/', '/es/') }, 'bad-content');
  is({ robotsTag: 'noindex' }, 'noindex');
  is({ robotsTag: 'noindex' }, 'ok', 'test.pokepedia.app');
});

test('local verdict tells a challenge, a block, an outage and a dead line apart', () => {
  const up = [{ finished: true }];
  const r = (category, extra) => ({ category, address: '188.114.96.5', ...extra });
  assert.equal(localVerdict([r('ok')], up, []), 'ok');
  assert.equal(localVerdict([r('unreachable')], [{ finished: false }], []), 'line-down');
  assert.equal(localVerdict([], up, []), 'dns-failure');
  assert.equal(localVerdict([r('challenge')], up, []), 'challenged:local 1/1');
  assert.equal(localVerdict([r('unreachable'), r('unreachable')], up, ['188.114.96.5']), 'down:blocked');
  assert.equal(localVerdict([r('unreachable'), r('ok')], up, ['188.114.96.5']), 'partial:blocked');
  assert.equal(localVerdict([r('unreachable')], up, null), 'down:unreachable');
  assert.equal(localVerdict([r('bad-content')], up, []), 'down:bad-content');
});

const probe = (country, category, family = 4) => ({ country, category, family });

test('global verdict: challenges and missing probes are never reported as ok', () => {
  const v = (...r) => globalVerdict(r);
  assert.equal(v(probe('ES', 'ok'), probe('US', 'ok')), 'ok');
  assert.equal(v(probe('ES', 'unreachable'), probe('ES', 'ok'), probe('US', 'ok')), 'partial:spain 1/2 (unreachable)');
  assert.equal(v(probe('ES', 'unreachable'), probe('US', 'http-error')), 'down:global (unreachable+http-error)');
  assert.equal(v(probe('ES', 'ok'), probe('US', 'ok'), probe('DE', 'redirect')), 'partial:abroad 1/2 (redirect)');
  assert.equal(v(probe('ES', 'challenge'), probe('US', 'ok')), 'challenged:spain 1/1');
  assert.equal(v(probe('ES', 'ok'), probe('US', 'ok'), probe('DE', 'challenge')), 'challenged:abroad 1/2');
  assert.equal(v(probe('ES', 'ok'), probe('ES', 'no-probe'), probe('US', 'ok')), 'incomplete:spain 1/2 without probe');
  assert.equal(v(probe('ES', 'no-probe'), probe('US', 'no-probe')), 'no-probes');
  assert.equal(v(probe('ES', 'ok', 6)), 'no-data');
});

test('every requested location appears, answered or not', () => {
  const measured = [
    { probe: { country: 'ES', asn: 3352 }, result: { status: 'finished', statusCode: 200, rawBody: good } },
    { probe: { country: 'ES', asn: 12479 }, result: { status: 'offline' } },
    { probe: { country: 'DE', asn: 24940 }, result: { status: 'finished', statusCode: 403, headers: { 'cf-mitigated': 'challenge' } } },
  ];
  measured.push({ probe: { country: 'ES', asn: 57269 }, result: { status: 'failed', rawOutput: 'Private IP ranges are not allowed.' } });
  const results = toResults(measured, 4, pikachu, 'pokepedia.app');
  assert.equal(results.length, 7);
  assert.deepEqual(results.filter((r) => r.category !== 'no-probe').map((r) => r.category), ['ok', 'challenge']);
});

const at = (min) => new Date(Date.UTC(2026, 11, 12, 18, min)).toISOString();

test('incidents: two failures open, a healthy check closes, neutral checks do nothing', () => {
  const e = (min, verdict) => ({ at: at(min), verdict, host: 'h', source: 'global' });
  let state = advance(undefined, e(0, 'partial:spain 1/5 (unreachable)'));
  assert.equal(state.message, undefined);
  state = advance(state.open, e(5, 'partial:spain 1/5 (unreachable)'));
  assert.match(state.message, /partial:spain/);
  assert.equal(state.event, 'opened');
  for (const neutral of ['no-quota', 'no-probes', 'incomplete:spain 1/5 without probe', 'line-down']) {
    state = advance(state.open, e(10, neutral));
    assert.equal(state.open.count, 2, neutral);
  }
  state = advance(state.open, e(30, 'challenged:abroad 1/2'));
  assert.equal(state.event, undefined, 'one healthy check is not a recovery');
  state = advance(state.open, e(45, 'ok'));
  assert.match(state.message, /recovered after 30 min/);
  assert.equal(state.event, 'recovered');
  assert.equal(advance(advance(undefined, e(0, 'challenged:spain 1/5')).open, e(5, 'challenged:spain 1/5')).open.count, 2);
});

const cli = (env, ...args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [new URL('./probe.mjs', import.meta.url).pathname, ...args], { env: { ...process.env, ...env } });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  child.on('exit', (code) => resolve({ code, out }));
});

test('the monitor failing is never mistaken for an availability result', async () => {
  const dir = tmp();
  const bad = await cli({ MONITOR_DIR: dir }, 'nonsense');
  assert.equal(bad.code, 3);
  assert.match(bad.out, /monitor error: .*unknown mode/);
  // A directory that cannot be created is an unexpected error too.
  writeFileSync(path.join(dir, 'file'), '');
  assert.equal((await cli({ MONITOR_DIR: path.join(dir, 'file') }, 'report')).code, 3);
});

test('two runs that measure nothing are reported once, apart from incidents', async () => {
  const dir = tmp();
  const run = () => record({ source: 'global', host: 'h', verdict: 'no-data', errors: ['ipv4: HTTP 401'], results: [] }, dir);
  assert.equal((await run()).wentBlind, false);
  const second = await run();
  assert.equal(second.wentBlind, true);
  assert.equal(second.event, undefined);
  assert.equal((await run()).wentBlind, false);
});

test('rotation compresses past months, deletes the oldest, keeps late writes', () => {
  const dir = tmp();
  for (const month of ['2026-09', '2026-10', '2026-11', '2026-12']) {
    writeFileSync(path.join(dir, `checks-${month}.jsonl`), `{"at":"${month}"}\n{"cut`);
  }
  rotate(dir, '2026-12', 2);
  assert.deepEqual(readdirSync(dir).sort(), ['checks-2026-10.jsonl.gz', 'checks-2026-11.jsonl.gz', 'checks-2026-12.jsonl']);
  writeFileSync(path.join(dir, 'checks-2026-11.jsonl'), '\n{"at":"2026-11 late"}\n');
  rotate(dir, '2026-12', 2);
  assert.deepEqual(history(dir).map((e) => e.at), ['2026-10', '2026-11', '2026-11 late', '2026-12']);
});

test('a lock left by a dead process is taken over', async () => {
  const dir = tmp();
  const lock = path.join(dir, '.lock');
  writeFileSync(lock, '1');
  await assert.rejects(withLock(dir, () => {}, { waitMs: 100 }), /busy/);
  utimesSync(lock, new Date(0), new Date(0));
  assert.equal(await withLock(dir, () => 'ran'), 'ran');
  assert.deepEqual(readdirSync(dir), []);
});

test('concurrent processes rotating and writing lose nothing', async () => {
  const dir = tmp();
  writeFileSync(path.join(dir, 'checks-2000-01.jsonl'), '{"at":"old","source":"global","verdict":"ok"}\n');
  const script = `import { record } from ${JSON.stringify(new URL('./probe.mjs', import.meta.url).href)};
    for (let i = 0; i < 10; i++) await record({ source: process.argv[1], host: 'h', verdict: 'down:http-error', results: [] }, ${JSON.stringify(dir)});`;
  await Promise.all(['local', 'global', 'local', 'global', 'local', 'global'].map((source) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, source], { stdio: ['ignore', 'ignore', 'inherit'] });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))));
  })));
  const entries = history(dir);
  assert.equal(entries.filter((e) => e.host === 'h').length, 60);
  assert.equal(entries.filter((e) => e.at === 'old').length, 1);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'state-local.json'), 'utf8')).open.count, 30);
});

test('report separates available, connected, challenged and unmeasured', () => {
  const g = (min, verdict, category, listed) => ({
    at: at(min), source: 'global', verdict, listedIps: listed ? ['x'] : [],
    results: [{ family: 4, country: 'ES', asn: 3352, category, timings: { firstByte: 20 } }],
  });
  const text = summarize([
    g(0, 'down:global (unreachable)', 'unreachable', true),
    g(15, 'down:global (unreachable)', 'unreachable', true),
    g(30, 'ok', 'ok', false),
    g(45, 'challenged:spain 1/1', 'challenge', false),
    g(60, 'no-probes', 'no-probe', false),
  ]).join('\n');
  assert.match(text, /global: 4 checks, 1 ok, 1 challenged, 2 failed, 1 without data, 1 incident\(s\), 45 min/);
  assert.match(text, /of 3 bad checks, 2 had a listed address/);
  assert.match(text, /ES Movistar\s+25\.0%\s+1\/2\/4, 1 challenged, 1 without probe/);
});

test('outage, challenge and missing measurement are different states', () => {
  assert.equal(stateOf('ok'), 'up');
  assert.equal(stateOf('partial:spain 4/5 (unreachable)'), 'outage');
  assert.equal(stateOf('down:global (http-error)'), 'outage');
  assert.equal(stateOf('challenged:spain 1/5'), 'challenge');
  assert.equal(stateOf('challenged:abroad 1/2'), 'challenge');
  for (const v of ['no-data', 'no-probes', 'no-quota', 'incomplete:spain 1/5 without probe', 'line-down']) {
    assert.equal(stateOf(v), 'no-measurement', v);
  }
});

test('a blind check is retried once, but not when the quota is gone', async () => {
  const runs = async (...verdicts) => {
    let calls = 0;
    const result = await retryIfBlind(async () => ({ verdict: verdicts[calls++] }), 1);
    return [result.verdict, calls];
  };
  assert.deepEqual(await runs('no-data', 'ok'), ['ok', 2]);
  assert.deepEqual(await runs('no-data', 'no-data', 'ok'), ['no-data', 2]);
  assert.deepEqual(await runs('no-quota', 'ok'), ['no-quota', 1]);
  assert.deepEqual(await runs('down:global (unreachable)', 'ok'), ['down:global (unreachable)', 1]);
});

test('a second scheduler only measures when the last measurement is old', async () => {
  const entries = [{ source: 'global', at: at(0), verdict: 'ok' }, { source: 'global', at: at(12), verdict: 'no-data' }];
  assert.equal(minutesSinceMeasured(entries, 'global', Date.parse(at(14))), 14);
  assert.equal(minutesSinceMeasured([], 'global'), Infinity);
  const dir = tmp();
  await record({ source: 'global', host: 'h', verdict: 'ok', results: [] }, dir);
  const out = path.join(dir, 'outputs');
  const { code, out: log } = await cli({ MONITOR_DIR: dir, MONITOR_MIN_INTERVAL_MIN: '10', GITHUB_OUTPUT: out }, 'global');
  assert.equal(code, 0);
  assert.match(log, /skipped: last measurement 0 min ago/);
  assert.equal(readFileSync(out, 'utf8'), 'state=skipped\n');
  assert.equal(history(dir).length, 1);
});

test('report shows the hours nobody measured', () => {
  const g = (min) => ({ at: at(min), source: 'global', verdict: 'ok', results: [] });
  assert.match(summarize([g(0), g(15), g(195)]).join('\n'), /coverage: 3 measured checks, longest gap 180 min, 1 gap\(s\) over 30 min totalling 180 min/);
});

test('a challenge incident that becomes an outage is announced again, once', () => {
  const e = (min, verdict) => ({ at: at(min), verdict, host: 'h', source: 'global' });
  let state = advance(undefined, e(0, 'challenged:spain 1/5'));
  state = advance(state.open, e(15, 'challenged:spain 1/5'));
  state = advance(state.open, e(30, 'partial:spain 4/5 (unreachable)'));
  assert.equal(state.event, 'opened');
  assert.match(state.message, /partial:spain 4\/5/);
  assert.equal(advance(state.open, e(45, 'partial:spain 4/5 (unreachable)')).event, undefined);
});

test('a flapping partial outage alerts once', () => {
  const e = (min, verdict) => ({ at: at(min), verdict, host: 'h', source: 'global' });
  const down = 'partial:spain 1/5 (bad-content)';
  let open;
  const events = [down, down, 'ok', down, 'ok', down, down, 'ok', 'ok'].map((verdict, i) => {
    const state = advance(open, e(i * 15, verdict));
    open = state.open;
    return state.event;
  }).filter(Boolean);
  assert.deepEqual(events, ['opened', 'recovered']);
});

test('automatic runs released together after a delay measure only once', async () => {
  const dir = tmp();
  await record({ source: 'global', host: 'h', verdict: 'ok', results: [] }, dir);
  for (let i = 0; i < 3; i++) {
    assert.match((await cli({ MONITOR_DIR: dir, MONITOR_MIN_INTERVAL_MIN: '10' }, 'global')).out, /skipped/);
  }
  assert.equal(history(dir).length, 1);
});

test('a probe that cannot reach an unrelated site either is not an outage', () => {
  const probe = (asn) => ({ country: 'ES', asn, city: 'Madrid' });
  const results = [3352, 12479].map((asn) => ({ ...probe(asn), family: 4, category: 'unreachable' }));
  const kept = discardBrokenProbes(results, [
    { probe: probe(3352), result: { status: 'failed' } },
    { probe: probe(12479), result: { status: 'finished' } },
  ]);
  assert.deepEqual(kept.map((r) => r.category), ['no-probe', 'unreachable']);
});

test('Globalping faults are never read as the site being down', async (t) => {
  const probe = { country: 'ES', asn: 3352, city: 'Madrid' };
  for (const result of [{ status: 'in-progress' }, { status: 'failed', rawOutput: 'connect ENETUNREACH 1.2.3.4:443 - Local (0.0.0.0:0)' }, { status: 'offline' }]) {
    assert.equal(toResults([{ probe, result }], 4, CHECKS[0])[0].category, 'no-probe', result.status);
  }
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(globalping(4, CHECKS[0]), /HTTP 503/);
});

test('the control check reuses the probes and runs only when something looks down', async (t) => {
  t.mock.method(globalThis, 'setTimeout', (fn) => queueMicrotask(fn));
  const probe = { country: 'ES', asn: 3352, city: 'Madrid', network: 'x' };
  const posts = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') {
      posts.push(JSON.parse(init.body));
      return Response.json({ id: `m${posts.length}` }, { status: 202 });
    }
    return Response.json({ status: 'finished', results: [{ probe, result: { status: 'failed', rawOutput: 'Request timed out' } }] });
  });
  const results = await globalping(4, CHECKS[0]);
  assert.equal(posts.length, 2);
  assert.equal(posts[1].locations, 'm1');
  assert.ok(results.every((r) => r.category === 'no-probe'));
});

test('availability is only confirmed by a healthy measurement with no open incident', () => {
  const open = { count: 3 };
  assert.equal(availabilityOf('ok'), 'confirmed');
  assert.equal(availabilityOf('ok', open), 'unconfirmed');
  for (const v of ['no-data', 'no-probes', 'no-quota', 'incomplete:spain 1/5 without probe', 'line-down']) {
    assert.equal(availabilityOf(v), 'unconfirmed', v);
    assert.equal(availabilityOf(v, open), 'unconfirmed', v);
  }
  assert.equal(availabilityOf('partial:spain 4/5 (unreachable)', { count: 1 }), 'unconfirmed');
  assert.equal(availabilityOf('partial:spain 4/5 (unreachable)', open), 'incident');
});
