#!/usr/bin/env node
// Availability probe for pokepedia.app, meant for a machine on a Spanish
// residential line (e.g. a Raspberry Pi). No dependencies; Node 20+.
//
//   node probe.mjs            one check from this line (run every 5 min)
//   node probe.mjs global     one check through Globalping: Spanish ISPs + abroad (every 15 min)
//   node probe.mjs report     incidents, durations and frequency from the log
//
// MONITOR_HOST watches another hostname (e.g. a test subdomain; give it its own
// MONITOR_DIR).
//
// Env: MONITOR_DIR (default ~/.pokepedia-monitor), ALERT_URL (optional: receives
// a plain-text POST when an incident opens or closes, e.g. an ntfy topic; kept
// and retried until delivered), MONITOR_KEEP_MONTHS (history kept, default 6),
// GLOBALPING_TOKEN (optional, raises the rate limit).
import { promises as dns } from 'node:dns';
import https from 'node:https';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import path from 'node:path';

const HOST = process.env.MONITOR_HOST ?? 'pokepedia.app';
const PAGE = '/es/pokemon/pikachu/';
const TIMEOUT_MS = 10_000;
// Sites that have nothing to do with ours: if they fail too, the line is down.
const CONTROLS = ['www.google.com', 'www.rediris.es'];
const ES_ASNS = { Movistar: 3352, Orange: 12479, Vodafone: 12430, DIGI: 57269, MasMovil: 15704 };
const NAMES = Object.fromEntries(Object.entries(ES_ASNS).map(([name, asn]) => [asn, name]));
const DIR = process.env.MONITOR_DIR ?? path.join(homedir(), '.pokepedia-monitor');
const KEEP_MONTHS = Number(process.env.MONITOR_KEEP_MONTHS ?? 6);
const NEUTRAL = ['no-data', 'line-down']; // says nothing about the site

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = async (url, init) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/** One HTTPS request pinned to one address, with the time each phase finished. */
function request(host, address, family, pagePath = '/') {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const at = {};
    const mark = (k) => (at[k] = Math.round(performance.now() - t0));
    const done = (extra) => resolve({ address, family, ...at, ...extra });
    const phase = () => (at.tls !== undefined ? 'http' : at.tcp !== undefined ? 'tls' : 'tcp');
    const req = https.request(
      {
        host, path: pagePath, method: 'HEAD', agent: false, family,
        // Answered on the next tick: a synchronous answer makes Node throw when
        // the connect fails at once (e.g. no IPv6 route).
        lookup: (_h, opts, cb) => process.nextTick(() => (opts.all ? cb(null, [{ address, family }]) : cb(null, address, family))),
      },
      (res) => { mark('ttfb'); res.resume(); done({ ok: res.statusCode < 400 || res.headers['cf-mitigated'] === 'challenge', status: res.statusCode, mitigated: res.headers['cf-mitigated'] }); req.destroy(); }
    );
    req.on('socket', (s) => { s.once('connect', () => mark('tcp')); s.once('secureConnect', () => mark('tls')); });
    const timer = setTimeout(() => req.destroy(new Error('timeout')), TIMEOUT_MS);
    req.on('error', (e) => done({ ok: false, phase: phase(), error: e.code ?? e.message }));
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}

async function resolveBoth(host) {
  const t0 = performance.now();
  const [v4, v6] = await Promise.all([dns.resolve4(host).catch(() => []), dns.resolve6(host).catch(() => [])]);
  return { v4, v6, ms: Math.round(performance.now() - t0) };
}

/** Public resolver answer (what most visitors get), independent of this LAN's resolver. */
async function resolvePublic(host) {
  try {
    const j = await getJson(`https://dns.google/resolve?name=${host}&type=A`);
    return (j.Answer ?? []).filter((a) => a.type === 1).map((a) => a.data);
  } catch {
    return [];
  }
}

async function blocklist() {
  try {
    const res = await fetch('https://hayahora.futbol/estado/blocked-any.txt', { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    return new Set((await res.text()).split(/\s+/).filter(Boolean));
  } catch {
    return null;
  }
}

async function hasIpv6() {
  const [ip] = await dns.resolve6('www.google.com').catch(() => []);
  return !!ip && (await request('www.google.com', ip, 6)).ok;
}

async function localCheck() {
  const [resolved, publicV4, listed, v6Works] = await Promise.all([resolveBoth(HOST), resolvePublic(HOST), blocklist(), hasIpv6()]);
  const v4 = [...new Set([...resolved.v4, ...publicV4])];
  const addresses = [...v4.map((a) => [a, 4]), ...(v6Works ? resolved.v6.map((a) => [a, 6]) : [])];
  const results = await Promise.all(addresses.map(([a, f]) => request(HOST, a, f, PAGE)));
  const controls = await Promise.all(CONTROLS.map(async (h) => {
    const [a] = (await resolveBoth(h)).v4;
    return a ? request(h, a, 4) : { ok: false };
  }));
  const listedIps = listed ? addresses.map(([a]) => a).filter((a) => listed.has(a)) : null;
  const verdict = localVerdict(results, controls, listedIps);
  return { source: 'local', host: HOST, verdict, dnsMs: resolved.ms, ipv6: v6Works, listedIps, results };
}

export function localVerdict(results, controls, listedIps) {
  if (!controls.some((c) => c.ok)) return 'line-down';
  if (!results.length) return 'dns-failure';
  const failed = results.filter((r) => !r.ok);
  if (!failed.length) return 'ok';
  const scope = failed.length === results.length ? 'down' : 'partial';
  if (failed.some((r) => r.phase === 'http' || r.status)) return `${scope}:http`;
  return failed.some((r) => listedIps?.includes(r.address)) ? `${scope}:blocked` : `${scope}:unreachable`;
}

async function globalping(ipVersion) {
  const headers = { 'content-type': 'application/json' };
  if (process.env.GLOBALPING_TOKEN) headers.authorization = `Bearer ${process.env.GLOBALPING_TOKEN}`;
  const { id } = await getJson('https://api.globalping.io/v1/measurements', {
    method: 'POST', headers,
    body: JSON.stringify({
      type: 'http', target: HOST,
      measurementOptions: { protocol: 'HTTPS', ipVersion, request: { method: 'HEAD', path: PAGE } },
      locations: [...Object.values(ES_ASNS).map((asn) => ({ magic: `ES+AS${asn}` })), { country: 'US' }, { country: 'DE' }],
    }),
  });
  // A blocked address only fails after the probe's own timeout: wait for it.
  let measurement;
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    measurement = await getJson(`https://api.globalping.io/v1/measurements/${id}`);
    if (measurement.status !== 'in-progress') break;
  }
  return measurement.results.map(({ probe, result }) => ({
    family: ipVersion, country: probe.country, asn: probe.asn, network: probe.network,
    // A Cloudflare challenge (datacenter probes get them) is a reachable site.
    ok: result.status === 'finished' && (result.statusCode < 400 || result.headers?.['cf-mitigated'] === 'challenge'),
    state: result.status, status: result.statusCode, address: result.resolvedAddress, timings: result.timings,
    measurement: id, mitigated: result.headers?.['cf-mitigated'],
  }));
}

async function globalCheck() {
  const results = [];
  const errors = [];
  for (const family of [4, 6]) {
    try {
      results.push(...(await globalping(family)));
    } catch (e) {
      errors.push(`ipv${family}: ${e.message}`);
    }
  }
  const listed = await blocklist();
  const listedIps = listed ? [...new Set(results.map((r) => r.address).filter((a) => listed.has(a)))] : null;
  return { source: 'global', host: HOST, verdict: globalVerdict(results), errors, listedIps, results };
}

// Not every probe has IPv6, so only IPv4 decides the verdict.
export function globalVerdict(results) {
  const v4 = results.filter((r) => r.family === 4);
  if (!v4.length) return 'no-data';
  const spain = v4.filter((r) => r.country === 'ES');
  const abroad = v4.filter((r) => r.country !== 'ES');
  const down = (list) => list.filter((r) => !r.ok).length;
  if (abroad.length && down(abroad) === abroad.length) return 'down:global';
  if (down(spain)) return `partial:spain ${down(spain)}/${spain.length}`;
  if (down(abroad)) return `partial:abroad ${down(abroad)}/${abroad.length}`;
  return 'ok';
}

/**
 * Incident bookkeeping: two bad checks in a row open one, the first good one
 * closes it. Returns the new state and, when something changed, a message.
 */
export function advance(open, entry) {
  if (NEUTRAL.includes(entry.verdict)) return { open };
  if (entry.verdict === 'ok') {
    if (!open || open.count < 2) return { open: undefined };
    const minutes = Math.round((Date.parse(entry.at) - Date.parse(open.since)) / 60000);
    return { open: undefined, message: `${entry.host} [${entry.source}] recovered after ${minutes} min` };
  }
  const next = open ? { ...open, count: open.count + 1 } : { since: entry.at, count: 1, verdict: entry.verdict };
  return { open: next, message: next.count === 2 ? `${entry.host} [${entry.source}] ${entry.verdict} since ${next.since}` : undefined };
}

/** One file per month; older months are compressed, the oldest deleted. */
export function rotate(dir, month, keep = KEEP_MONTHS) {
  for (const name of readdirSync(dir)) {
    const m = name.match(/^checks-(\d{4}-\d{2})\.jsonl$/);
    if (m && m[1] < month) {
      writeFileSync(path.join(dir, `${name}.gz`), gzipSync(readFileSync(path.join(dir, name))));
      unlinkSync(path.join(dir, name));
    }
  }
  const archived = readdirSync(dir).filter((n) => /^checks-.*\.jsonl\.gz$/.test(n)).sort();
  for (const name of archived.slice(0, Math.max(0, archived.length - keep))) unlinkSync(path.join(dir, name));
}

export function history(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => /^checks-.*\.jsonl(\.gz)?$/.test(n))
    .sort()
    .flatMap((n) => {
      const raw = readFileSync(path.join(dir, n));
      return (n.endsWith('.gz') ? gunzipSync(raw) : raw).toString().split('\n').filter(Boolean).flatMap((line) => {
        try { return [JSON.parse(line)]; } catch { return []; } // a line cut by a power failure
      });
    });
}

async function deliver(queue) {
  if (!process.env.ALERT_URL) return [];
  const left = [...queue];
  while (left.length) {
    try {
      const res = await fetch(process.env.ALERT_URL, { method: 'POST', body: left[0], signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      left.shift();
    } catch (e) {
      console.error(`alert not delivered, will retry: ${e.message}`);
      break;
    }
  }
  return left.slice(-50);
}

async function record(check, dir = DIR) {
  mkdirSync(dir, { recursive: true });
  const entry = { at: new Date().toISOString(), ...check };
  const month = entry.at.slice(0, 7);
  rotate(dir, month);
  appendFileSync(path.join(dir, `checks-${month}.jsonl`), JSON.stringify(entry) + '\n');
  // One state file per source: the local and global timers may overlap.
  const file = path.join(dir, `state-${entry.source}.json`);
  let state = {};
  try { state = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }
  const { open, message } = advance(state.open, entry);
  const queue = [...(state.queue ?? []), ...(message ? [message] : [])];
  writeFileSync(file, JSON.stringify({ open, queue }));
  writeFileSync(file, JSON.stringify({ open, queue: await deliver(queue) }));
  return { entry, message };
}

export function summarize(entries) {
  const lines = [];
  for (const source of ['local', 'global']) {
    const own = entries.filter((e) => e.source === source && !NEUTRAL.includes(e.verdict));
    const incidents = [];
    let current;
    for (const e of own) {
      if (e.verdict === 'ok') {
        if (current && current.checks >= 2) incidents.push({ ...current, until: e.at });
        current = undefined;
      } else {
        current ??= { since: e.at, checks: 0, verdict: e.verdict };
        current.checks++;
        current.last = e.at;
      }
    }
    if (current && current.checks >= 2) incidents.push({ ...current, until: current.last, open: true });
    const total = incidents.reduce((a, i) => a + (Date.parse(i.until) - Date.parse(i.since)) / 60000, 0);
    lines.push(`${source}: ${own.length} checks, ${own.filter((e) => e.verdict === 'ok').length} ok, ${incidents.length} incident(s), ${Math.round(total)} min`);
    for (const i of incidents) lines.push(`  ${i.since} -> ${i.open ? `open (last seen ${i.until})` : i.until}  ${i.verdict}`);
    if (!own.length) continue;
    // Does the blocklist explain what was measured?
    const listed = own.filter((e) => e.listedIps?.length);
    lines.push(`  hayahora: of ${own.length - own.filter((e) => e.verdict === 'ok').length} failed checks, ${listed.filter((e) => e.verdict !== 'ok').length} had a listed address; ${listed.filter((e) => e.verdict === 'ok').length} passed despite one`);
  }
  // Availability per operator / vantage point (Globalping, IPv4).
  const networks = new Map();
  for (const e of entries.filter((x) => x.source === 'global')) {
    for (const r of e.results.filter((x) => x.family === 4)) {
      const key = `${r.country} ${NAMES[r.asn] ?? (r.country === 'ES' ? r.network : 'abroad')}`;
      const n = networks.get(key) ?? { ok: 0, total: 0, ttfb: [] };
      n.total++;
      if (r.ok) n.ok++;
      if (r.ok && r.timings?.firstByte != null) n.ttfb.push(r.timings.firstByte);
      networks.set(key, n);
    }
  }
  if (networks.size) lines.push('per operator (global checks, IPv4):');
  for (const [key, n] of [...networks].sort()) {
    const median = n.ttfb.sort((a, b) => a - b)[Math.floor(n.ttfb.length / 2)];
    lines.push(`  ${key.padEnd(14)} ${n.ok}/${n.total} = ${((100 * n.ok) / n.total).toFixed(1)}%${median != null ? `  ttfb median ${median} ms` : ''}`);
  }
  return lines;
}

async function main(mode = 'local') {
  if (mode === 'report') return console.log(summarize(history(DIR)).join('\n'));
  if (!['local', 'global'].includes(mode)) throw new Error(`unknown mode: ${mode}`);
  const { entry, message } = await record(mode === 'global' ? await globalCheck() : await localCheck());
  console.log(entry.verdict, entry.listedIps?.length ? `listed=${entry.listedIps.join(',')}` : '', entry.errors?.join('; ') ?? '');
  for (const r of entry.results) {
    console.log(' ', (r.network ?? '').slice(0, 24).padEnd(24), `v${r.family}`, String(r.address ?? '-').padEnd(26), r.ok ? `${r.status}${r.mitigated ? ` (${r.mitigated})` : ''}` : `FAIL ${r.phase ?? r.status ?? r.state} ${r.error ?? r.mitigated ?? ''}`,
      r.timings ? `dns=${r.timings.dns} tcp=${r.timings.tcp} tls=${r.timings.tls} ttfb=${r.timings.firstByte}` : `tcp=${r.tcp ?? '-'} tls=${r.tls ?? '-'} ttfb=${r.ttfb ?? '-'}`);
  }
  if (message) console.log('ALERT:', message);
  process.exitCode = entry.verdict === 'ok' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
