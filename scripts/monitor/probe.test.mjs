// node --test scripts/monitor/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { localVerdict, globalVerdict, advance, rotate, history, summarize } from './probe.mjs';

const up = [{ ok: true }];
const fail = (extra) => ({ ok: false, address: '188.114.96.5', phase: 'tcp', ...extra });

test('local verdict tells a block from an outage from a dead line', () => {
  assert.equal(localVerdict([{ ok: true }], up, []), 'ok');
  assert.equal(localVerdict([fail()], [{ ok: false }], []), 'line-down');
  assert.equal(localVerdict([], up, []), 'dns-failure');
  assert.equal(localVerdict([fail(), fail()], up, ['188.114.96.5']), 'down:blocked');
  assert.equal(localVerdict([fail(), { ok: true }], up, ['188.114.96.5']), 'partial:blocked');
  assert.equal(localVerdict([fail()], up, ['1.2.3.4']), 'down:unreachable');
  assert.equal(localVerdict([fail()], up, null), 'down:unreachable');
  assert.equal(localVerdict([fail({ phase: undefined, status: 503 })], up, []), 'down:http');
});

test('global verdict', () => {
  const r = (country, ok, family = 4) => ({ country, ok, family });
  assert.equal(globalVerdict([r('ES', true), r('US', true)]), 'ok');
  assert.equal(globalVerdict([r('ES', false), r('ES', true), r('US', true)]), 'partial:spain 1/2');
  assert.equal(globalVerdict([r('ES', false), r('US', false)]), 'down:global');
  assert.equal(globalVerdict([r('ES', true), r('US', true), r('DE', false)]), 'partial:abroad 1/2');
  assert.equal(globalVerdict([r('ES', false, 6)]), 'no-data');
});

test('an incident needs two failures, closes on the first success, ignores neutral checks', () => {
  const at = (min, verdict) => ({ at: new Date(Date.UTC(2026, 11, 12, 18, min)).toISOString(), verdict, host: 'h', source: 'local' });
  let state = advance(undefined, at(0, 'down:blocked'));
  assert.equal(state.message, undefined);
  state = advance(state.open, at(5, 'down:blocked'));
  assert.match(state.message, /down:blocked since/);
  state = advance(state.open, at(10, 'line-down'));
  assert.equal(state.open.count, 2);
  state = advance(state.open, at(30, 'ok'));
  assert.match(state.message, /recovered after 30 min/);
  assert.equal(state.open, undefined);
  assert.equal(advance(advance(undefined, at(0, 'down:http')).open, at(5, 'ok')).message, undefined);
});

test('rotation compresses past months, deletes the oldest, keeps history readable', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mon-'));
  for (const month of ['2026-09', '2026-10', '2026-11', '2026-12']) {
    writeFileSync(path.join(dir, `checks-${month}.jsonl`), `{"at":"${month}","source":"local","verdict":"ok"}\n{"cut`);
  }
  rotate(dir, '2026-12', 2);
  assert.deepEqual(readdirSync(dir).sort(), ['checks-2026-10.jsonl.gz', 'checks-2026-11.jsonl.gz', 'checks-2026-12.jsonl']);
  assert.deepEqual(history(dir).map((e) => e.at), ['2026-10', '2026-11', '2026-12']);
});

test('report: incidents, blocklist agreement and availability per operator', () => {
  const g = (min, verdict, ok) => ({
    at: new Date(Date.UTC(2026, 11, 12, 18, min)).toISOString(), source: 'global', verdict, listedIps: ok ? [] : ['x'],
    results: [{ family: 4, country: 'ES', asn: 3352, ok, timings: { firstByte: 20 } }],
  });
  const text = summarize([g(0, 'partial:spain 1/1', false), g(15, 'partial:spain 1/1', false), g(30, 'ok', true)]).join('\n');
  assert.match(text, /global: 3 checks, 1 ok, 1 incident\(s\), 30 min/);
  assert.match(text, /of 2 failed checks, 2 had a listed address/);
  assert.match(text, /ES Movistar\s+1\/3 = 33\.3%/);
});
