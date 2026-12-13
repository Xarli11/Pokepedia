#!/usr/bin/env node
// Availability probe for pokepedia.app. No dependencies; Node 18+.
//
//   node probe.mjs global     one check through Globalping: Spanish ISPs + abroad
//   node probe.mjs            one check from this machine's line
//   node probe.mjs report     incidents, durations and availability from the log
//
// Connectivity and availability are different things: an answer only counts as
// available when a GET returns the expected content. Cloudflare challenges,
// redirects, error pages served with 200 and missing probes each have their own
// category.
//
// Exit code: 0 available, 10 the check ran and found something else, anything
// else the monitor itself failed. Under GitHub Actions the step outputs say
// whether an incident opened or closed, or the monitor went blind.
//
// MONITOR_HOST watches another hostname (give it its own MONITOR_DIR).
// Env: MONITOR_DIR (default ~/.pokepedia-monitor), ALERT_URL (optional: receives
// a plain-text POST when an incident opens or closes; kept and retried until
// delivered), MONITOR_KEEP_MONTHS (history kept, default 6), GLOBALPING_TOKEN
// (optional, raises the rate limit).
import { promises as dns } from 'node:dns';
import https from 'node:https';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, unlinkSync, renameSync, statSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import path from 'node:path';

const HOST = process.env.MONITOR_HOST ?? 'pokepedia.app';
// The canonical host is pokepedia.app whichever hostname is being watched.
const SITE = 'https://pokepedia.app';
const page = (p) => ({ path: p, expect: new RegExp(`<link rel="canonical" href="${SITE}${p}"`) });
// One per run, in turn, so every kind of content gets a real GET.
export const CHECKS = [
  page('/es/pokemon/pikachu/'),
  page('/es/'),
  page('/es/movimientos/surf/'),
  { path: '/sitemap.xml', expect: /<(urlset|sitemapindex)[\s>]/ },
  page('/en/pokemon/eevee/'),
  { path: '/robots.txt', expect: new RegExp(`Sitemap: ${SITE}/sitemap.xml`) },
];
export const checkFor = (time) => CHECKS[Math.floor(time / (15 * 60_000)) % CHECKS.length];
const ERROR_TITLE = /<title>\s*(4\d\d|5\d\d|error\b|just a moment|attention required)/i;
const BODY_LIMIT = 64 * 1024;
const TIMEOUT_MS = 10_000;
// Sites that have nothing to do with ours: if they fail too, the line is down.
const CONTROLS = ['www.google.com', 'www.rediris.es'];
const ES_ASNS = { Movistar: 3352, Orange: 12479, Vodafone: 12430, DIGI: 57269, MasMovil: 15704 };
const NAMES = Object.fromEntries(Object.entries(ES_ASNS).map(([name, asn]) => [asn, name]));
const DIR = process.env.MONITOR_DIR ?? path.join(homedir(), '.pokepedia-monitor');
const KEEP_MONTHS = Number(process.env.MONITOR_KEEP_MONTHS ?? 6);
// Says nothing about the site: never opens or closes an incident.
const isNeutral = (v) => /^(no-data|no-probes|no-quota|line-down|incomplete)/.test(v);
// Nothing could be measured at all: two in a row is a monitor failure.
const isBlind = (v) => /^(no-data|no-probes|no-quota)/.test(v);
// A challenge only to probes abroad (datacenters) is not an outage for visitors,
// but it is not counted as full availability either.
const isHealthy = (v) => v === 'ok' || v.startsWith('challenged:abroad');

/**
 * What a verdict says about the site. Missing measurements are their own state:
 * they are neither an outage nor proof that the site works.
 */
export function stateOf(verdict) {
  if (isNeutral(verdict)) return 'no-measurement';
  if (verdict === 'ok') return 'up';
  return verdict.startsWith('challenged') ? 'challenge' : 'outage';
}

/** What one response means. `finished` is false when no HTTP answer arrived. */
export function classify({ finished, status, mitigated, body = '', robotsTag }, check, host = HOST) {
  if (!finished || status === undefined) return 'unreachable';
  if (mitigated === 'challenge') return 'challenge';
  if (status >= 300 && status < 400) return 'redirect';
  if (status !== 200) return 'http-error';
  if (ERROR_TITLE.test(body) || !check.expect.test(body)) return 'bad-content';
  // Production marked noindex would be an SEO incident, however fine it looks.
  if (host === 'pokepedia.app' && /noindex/i.test(robotsTag ?? '')) return 'noindex';
  return 'ok';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = async (url, init) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/** One HTTPS request pinned to one address, with the time each phase finished. */
function request(host, address, family, pagePath = '/', method = 'GET') {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const at = {};
    const mark = (k) => (at[k] = Math.round(performance.now() - t0));
    const done = (extra) => resolve({ address, family, ...at, ...extra });
    const phase = () => (at.tls !== undefined ? 'http' : at.tcp !== undefined ? 'tls' : 'tcp');
    const req = https.request(
      {
        host, path: pagePath, method, agent: false, family,
        headers: { 'user-agent': 'pokepedia-monitor' },
        // Answered on the next tick: a synchronous answer makes Node throw when
        // the connect fails at once (e.g. no IPv6 route).
        lookup: (_h, opts, cb) => process.nextTick(() => (opts.all ? cb(null, [{ address, family }]) : cb(null, address, family))),
      },
      (res) => {
        mark('ttfb');
        let body = '';
        const answer = () => {
          done({ finished: true, status: res.statusCode, mitigated: res.headers['cf-mitigated'], robotsTag: res.headers['x-robots-tag'], body });
          req.destroy();
        };
        res.setEncoding('utf8');
        res.on('data', (d) => { body += d; if (body.length >= BODY_LIMIT) answer(); });
        res.on('end', answer);
      }
    );
    req.on('socket', (s) => { s.once('connect', () => mark('tcp')); s.once('secureConnect', () => mark('tls')); });
    const timer = setTimeout(() => req.destroy(new Error('timeout')), TIMEOUT_MS);
    req.on('error', (e) => done({ finished: false, phase: phase(), error: e.code ?? e.message }));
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
  return !!ip && (await request('www.google.com', ip, 6, '/', 'HEAD')).finished === true;
}

async function localCheck() {
  const [resolved, publicV4, listed, v6Works] = await Promise.all([resolveBoth(HOST), resolvePublic(HOST), blocklist(), hasIpv6()]);
  const v4 = [...new Set([...resolved.v4, ...publicV4])];
  const addresses = [...v4.map((a) => [a, 4]), ...(v6Works ? resolved.v6.map((a) => [a, 6]) : [])];
  const check = checkFor(Date.now());
  const results = (await Promise.all(addresses.map(([a, f]) => request(HOST, a, f, check.path)))).map(({ body, ...r }) => ({
    ...r, category: classify({ ...r, body }, check),
  }));
  const controls = await Promise.all(CONTROLS.map(async (h) => {
    const [a] = (await resolveBoth(h)).v4;
    return a ? request(h, a, 4, '/', 'HEAD') : { finished: false };
  }));
  const listedIps = listed ? addresses.map(([a]) => a).filter((a) => listed.has(a)) : null;
  const verdict = localVerdict(results, controls, listedIps);
  return { source: 'local', host: HOST, path: check.path, verdict, dnsMs: resolved.ms, ipv6: v6Works, listedIps, results };
}

export function localVerdict(results, controls, listedIps) {
  if (!controls.some((c) => c.finished)) return 'line-down';
  if (!results.length) return 'dns-failure';
  const failed = results.filter((r) => r.category !== 'ok');
  if (!failed.length) return 'ok';
  if (failed.every((r) => r.category === 'challenge')) return `challenged:local ${failed.length}/${results.length}`;
  const scope = failed.length === results.length ? 'down' : 'partial';
  const answered = failed.find((r) => r.category !== 'unreachable');
  if (answered) return `${scope}:${answered.category}`;
  if (failed.some((r) => r.phase === 'http')) return `${scope}:http-timeout`;
  return failed.some((r) => listedIps?.includes(r.address)) ? `${scope}:blocked` : `${scope}:unreachable`;
}

const LOCATIONS = [...Object.values(ES_ASNS).map((asn) => ({ country: 'ES', asn })), { country: 'US' }, { country: 'DE' }];
const API = 'https://api.globalping.io/v1';
const apiHeaders = () => ({
  'content-type': 'application/json',
  ...(process.env.GLOBALPING_TOKEN && { authorization: `Bearer ${process.env.GLOBALPING_TOKEN}` }),
});

/** Tests still allowed this hour (plus credits, with a token); null if unknown. */
export async function quota() {
  try {
    const j = await getJson(`${API}/limits`, { headers: apiHeaders() });
    return j.rateLimit.measurements.create.remaining + (j.credits?.remaining ?? 0);
  } catch {
    return null;
  }
}

/** One entry per requested location, including those no probe answered for. */
export function toResults(measured, ipVersion, check, host = HOST) {
  const left = [...measured];
  return LOCATIONS.map((wanted) => {
    const i = left.findIndex((m) => m.probe.country === wanted.country && (!wanted.asn || m.probe.asn === wanted.asn));
    if (i < 0) return { family: ipVersion, ...wanted, category: 'no-probe' };
    const [{ probe, result }] = left.splice(i, 1);
    // A probe that is offline, never finished, has no route of that family, or
    // whose resolver answers with a private address (local filtering), measured
    // nothing about the site.
    const useless = result.status === 'offline' || result.status === 'in-progress'
      || /Private IP ranges|ENETUNREACH|EAFNOSUPPORT|EADDRNOTAVAIL/i.test(result.rawOutput ?? '');
    const category = useless ? 'no-probe' : classify({
      finished: result.status === 'finished', status: result.statusCode, mitigated: result.headers?.['cf-mitigated'],
      body: result.rawBody ?? '', robotsTag: result.headers?.['x-robots-tag'],
    }, check, host);
    return {
      family: ipVersion, country: probe.country, asn: probe.asn, city: probe.city, network: probe.network, category,
      status: result.statusCode, address: result.resolvedAddress, timings: result.timings,
    };
  });
}

/** Creates a measurement and waits for it; null when no probe matches. */
async function measure(body) {
  const res = await fetch(`${API}/measurements`, {
    method: 'POST', headers: apiHeaders(), signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify(body),
  });
  if (res.status === 422) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { id } = await res.json();
  // A blocked address only fails after the probe's own timeout: wait for it.
  let measurement;
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    measurement = await getJson(`${API}/measurements/${id}`, { headers: apiHeaders() });
    if (measurement.status !== 'in-progress') break;
  }
  return { id, results: measurement.results };
}

/**
 * A probe that cannot reach an unrelated site either says nothing about ours:
 * its 'unreachable' becomes 'no-probe'.
 */
export function discardBrokenProbes(results, control) {
  const key = (p) => `${p.country} ${p.asn} ${p.city}`;
  const broken = new Set(control.filter((c) => c.result.status !== 'finished').map((c) => key(c.probe)));
  return results.map((r) => (r.category === 'unreachable' && broken.has(key(r)) ? { ...r, category: 'no-probe', probeFault: true } : r));
}

export async function globalping(ipVersion, check) {
  const measured = await measure({
    type: 'http', target: HOST,
    measurementOptions: { protocol: 'HTTPS', ipVersion, request: { method: 'GET', path: check.path } },
    locations: LOCATIONS.map(({ country, asn }) => ({ magic: asn ? `${country}+AS${asn}` : country })),
  });
  if (!measured) return toResults([], ipVersion, check);
  let results = toResults(measured.results, ipVersion, check).map((r) => ({ ...r, measurement: measured.id }));
  // Only when something looks down, and only for IPv4, which decides the verdict.
  if (ipVersion === 4 && results.some((r) => r.category === 'unreachable')) {
    try {
      // A measurement id as location reuses the very same probes.
      const control = await measure({
        type: 'http', target: CONTROLS[0], locations: measured.id,
        measurementOptions: { protocol: 'HTTPS', ipVersion, request: { method: 'HEAD', path: '/' } },
      });
      if (control) results = discardBrokenProbes(results, control.results);
    } catch (e) {
      console.error(`monitor warning: control check failed, keeping results (${e.message})`);
    }
  }
  return results;
}

async function globalCheck() {
  const check = checkFor(Date.now());
  const base = { source: 'global', host: HOST, path: check.path };
  const remaining = await quota();
  if (remaining !== null && remaining < LOCATIONS.length) {
    return { ...base, verdict: 'no-quota', quota: remaining, errors: [`${remaining} tests left, ${LOCATIONS.length} needed`], listedIps: null, results: [] };
  }
  const results = [];
  const errors = [];
  // IPv4 first: it decides the verdict, so it gets the quota if there is little.
  for (const family of [4, 6]) {
    if (family === 6 && remaining !== null && remaining < 2 * LOCATIONS.length) {
      errors.push('ipv6 skipped: quota');
      continue;
    }
    try {
      results.push(...(await globalping(family, check)));
    } catch (e) {
      errors.push(`ipv${family}: ${e.message}`);
    }
  }
  const listed = await blocklist();
  const listedIps = listed ? [...new Set(results.map((r) => r.address).filter((a) => listed.has(a)))] : null;
  return { ...base, verdict: globalVerdict(results), quota: remaining, errors, listedIps, results };
}

// Not every probe has IPv6, so only IPv4 decides the verdict.
export function globalVerdict(results) {
  const v4 = results.filter((r) => r.family === 4);
  if (!v4.length) return 'no-data';
  const measured = v4.filter((r) => r.category !== 'no-probe');
  if (!measured.length) return 'no-probes';
  const isDown = (r) => !['ok', 'challenge', 'no-probe'].includes(r.category);
  const groups = { spain: v4.filter((r) => r.country === 'ES'), abroad: v4.filter((r) => r.country !== 'ES') };
  const count = (list, test) => `${list.filter(test).length}/${list.filter((r) => r.category !== 'no-probe').length}`;
  const kinds = [...new Set(measured.filter(isDown).map((r) => r.category))].join('+');
  if (measured.every(isDown)) return `down:global (${kinds})`;
  for (const [name, list] of Object.entries(groups)) {
    if (list.some(isDown)) return `partial:${name} ${count(list, isDown)} (${kinds})`;
  }
  const challenged = (r) => r.category === 'challenge';
  if (groups.spain.some(challenged)) return `challenged:spain ${count(groups.spain, challenged)}`;
  for (const [name, list] of Object.entries(groups)) {
    const absent = list.filter((r) => r.category === 'no-probe').length;
    if (absent) return `incomplete:${name} ${absent}/${list.length} without probe`;
  }
  if (groups.abroad.some(challenged)) return `challenged:abroad ${count(groups.abroad, challenged)}`;
  return 'ok';
}

/**
 * The only three things a run may claim about the site. Availability is
 * confirmed solely by a healthy measurement with no incident left open.
 */
export function availabilityOf(verdict, open) {
  const incident = open?.count >= 2;
  if (isHealthy(verdict)) return incident ? 'unconfirmed' : 'confirmed';
  if (isNeutral(verdict)) return 'unconfirmed';
  return incident ? 'incident' : 'unconfirmed';
}

/** Runs `check` once more if nothing at all could be measured (not for quota). */
export async function retryIfBlind(check, waitMs) {
  const first = await check();
  if (!isBlind(first.verdict) || first.verdict === 'no-quota') return first;
  await sleep(waitMs);
  return check();
}

/** Minutes since the last check that measured something, or Infinity. */
export function minutesSinceMeasured(entries, source, now = Date.now()) {
  const last = entries.filter((e) => e.source === source && !isBlind(e.verdict)).map((e) => Date.parse(e.at));
  return last.length ? (now - Math.max(...last)) / 60_000 : Infinity;
}

/**
 * Incident bookkeeping: two bad checks in a row open one, the first good one
 * closes it. Returns the new state and, when something changed, a message.
 */
export function advance(open, entry) {
  if (isNeutral(entry.verdict)) return { open };
  if (isHealthy(entry.verdict)) {
    if (!open || open.count < 2) return { open: undefined };
    // Two healthy checks in a row close it: a single lucky probe would reopen
    // the incident, and alert again, a quarter of an hour later.
    if (!open.healthySince) return { open: { ...open, healthySince: entry.at } };
    const minutes = Math.round((Date.parse(open.healthySince) - Date.parse(open.since)) / 60000);
    return { open: undefined, event: 'recovered', message: `${entry.host} [${entry.source}] recovered after ${minutes} min` };
  }
  const next = open ? { ...open, count: open.count + 1 } : { since: entry.at, count: 1, verdict: entry.verdict };
  delete next.healthySince;
  // An incident that started as a challenge and became an outage is news again.
  const escalated = next.count > 2 && stateOf(next.verdict) === 'challenge' && stateOf(entry.verdict) === 'outage';
  if (escalated) next.verdict = entry.verdict;
  if (next.count !== 2 && !escalated) return { open: next };
  return { open: next, event: 'opened', message: `${entry.host} [${entry.source}] ${entry.verdict} since ${next.since}` };
}

/** Exclusive access to a monitor directory: timers or runners may overlap. */
export async function withLock(dir, fn, { waitMs = 30_000, staleMs = 60_000 } = {}) {
  mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, '.lock');
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx' });
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // Left behind by a killed process. Renaming first: only one can take it.
      try {
        if (Date.now() - statSync(lock).mtimeMs > staleMs) {
          renameSync(lock, `${lock}.${process.pid}`);
          unlinkSync(`${lock}.${process.pid}`);
          continue;
        }
      } catch { continue; }
      if (Date.now() > deadline) throw new Error(`monitor directory busy: ${lock}`);
      await sleep(20 + Math.random() * 30);
    }
  }
  try {
    return await fn();
  } finally {
    unlinkSync(lock);
  }
}

const replaceFile = (file, data) => {
  writeFileSync(`${file}.tmp`, data);
  renameSync(`${file}.tmp`, file);
};

/** One file per month; older months are compressed, the oldest deleted. Call under withLock. */
export function rotate(dir, month, keep = KEEP_MONTHS) {
  for (const name of readdirSync(dir)) {
    const m = name.match(/^checks-(\d{4}-\d{2})\.jsonl$/);
    if (m && m[1] < month) {
      const gz = path.join(dir, `${name}.gz`);
      // A late write to an archived month is appended as another gzip member.
      const members = [...(existsSync(gz) ? [readFileSync(gz)] : []), gzipSync(readFileSync(path.join(dir, name)))];
      replaceFile(gz, Buffer.concat(members));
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

/** Returns the messages that were delivered. */
async function deliver(queue) {
  const sent = [];
  if (!process.env.ALERT_URL) return queue;
  for (const message of queue) {
    try {
      const res = await fetch(process.env.ALERT_URL, { method: 'POST', body: message, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      sent.push(message);
    } catch (e) {
      console.error(`alert not delivered, will retry: ${e.message}`);
      break;
    }
  }
  return sent;
}

export async function record(check, dir = DIR) {
  const entry = { at: new Date().toISOString(), ...check };
  const month = entry.at.slice(0, 7);
  const file = path.join(dir, `state-${entry.source}.json`);
  const read = () => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') console.error(`monitor warning: state unreadable, starting over (${e.message})`);
      return {};
    }
  };
  const { message, event, wentBlind, blindStreak, availability, queue } = await withLock(dir, () => {
    rotate(dir, month);
    appendFileSync(path.join(dir, `checks-${month}.jsonl`), JSON.stringify(entry) + '\n');
    const state = read();
    const { open, message, event } = advance(state.open, entry);
    const blind = isBlind(entry.verdict) ? (state.blind ?? 0) + 1 : 0;
    const wentBlind = blind === 2;
    const blindness = wentBlind ? [`${entry.host} [${entry.source}] monitor cannot measure: ${entry.verdict} ${entry.errors?.join('; ') ?? ''}`] : [];
    const queue = [...(state.queue ?? []), ...(message ? [message] : []), ...blindness].slice(-50);
    replaceFile(file, JSON.stringify({ open, blind, queue }));
    return { message, event, wentBlind, blindStreak: blind, availability: availabilityOf(entry.verdict, open), queue };
  });
  // Network outside the lock; then drop only what was actually sent.
  const sent = await deliver(queue);
  if (sent.length) {
    await withLock(dir, () => {
      const state = read();
      replaceFile(file, JSON.stringify({ ...state, queue: (state.queue ?? []).filter((m) => !sent.includes(m)) }));
    });
  }
  return { entry, message, event, wentBlind, blindStreak, availability };
}

export function summarize(entries) {
  const lines = [];
  for (const source of ['local', 'global']) {
    const all = entries.filter((e) => e.source === source);
    const own = all.filter((e) => !isNeutral(e.verdict));
    const incidents = [];
    let current;
    for (const e of own) {
      if (isHealthy(e.verdict)) {
        // Same rule as advance(): the second healthy check in a row closes it.
        if (current && current.checks >= 2 && !current.healthySince) {
          current.healthySince = e.at;
          continue;
        }
        if (current?.healthySince) incidents.push({ ...current, until: current.healthySince });
        current = undefined;
      } else {
        if (current) delete current.healthySince;
        current ??= { since: e.at, checks: 0, verdict: e.verdict };
        current.checks++;
        current.last = e.at;
      }
    }
    if (current?.healthySince) incidents.push({ ...current, until: current.healthySince });
    else if (current && current.checks >= 2) incidents.push({ ...current, until: current.last, open: true });
    const total = incidents.reduce((a, i) => a + (Date.parse(i.until) - Date.parse(i.since)) / 60000, 0);
    const ok = own.filter((e) => e.verdict === 'ok').length;
    const challenged = own.filter((e) => e.verdict.startsWith('challenged')).length;
    lines.push(`${source}: ${own.length} checks, ${ok} ok, ${challenged} challenged, ${own.length - ok - challenged} failed, ${all.length - own.length} without data, ${incidents.length} incident(s), ${Math.round(total)} min`);
    for (const i of incidents) lines.push(`  ${i.since} -> ${i.open ? `open (last seen ${i.until})` : i.until}  ${i.verdict}`);
    if (!own.length) continue;
    // Does the blocklist explain what was measured?
    const bad = own.filter((e) => !isHealthy(e.verdict));
    lines.push(`  hayahora: of ${bad.length} bad checks, ${bad.filter((e) => e.listedIps?.length).length} had a listed address; ${own.filter((e) => e.verdict === 'ok' && e.listedIps?.length).length} passed despite one`);
  }
  // Did the checks actually run? Hours without one are unknown, not available.
  const times = entries.filter((e) => e.source === 'global' && !isBlind(e.verdict)).map((e) => Date.parse(e.at)).sort((a, b) => a - b);
  if (times.length > 1) {
    const gaps = times.slice(1).map((t, i) => (t - times[i]) / 60_000);
    const late = gaps.filter((g) => g > 30);
    lines.push(`coverage: ${times.length} measured checks, longest gap ${Math.round(Math.max(...gaps))} min, ${late.length} gap(s) over 30 min totalling ${Math.round(late.reduce((a, g) => a + g, 0))} min`);
  }
  // Per operator / vantage point (Globalping, IPv4).
  const networks = new Map();
  for (const e of entries.filter((x) => x.source === 'global')) {
    for (const r of e.results.filter((x) => x.family === 4)) {
      const key = `${r.country} ${NAMES[r.asn] ?? (r.country === 'ES' ? r.network : 'abroad')}`;
      const n = networks.get(key) ?? { connected: 0, available: 0, challenge: 0, measured: 0, absent: 0, ttfb: [] };
      if (r.category === 'no-probe') n.absent++;
      else {
        n.measured++;
        if (r.category !== 'unreachable') n.connected++;
        if (r.category === 'ok') n.available++;
        if (r.category === 'challenge') n.challenge++;
        if (r.category === 'ok' && r.timings?.firstByte != null) n.ttfb.push(r.timings.firstByte);
      }
      networks.set(key, n);
    }
  }
  if (networks.size) lines.push('per operator (global checks, IPv4): content available / connected / measured');
  const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
  for (const [key, n] of [...networks].sort()) {
    const median = n.ttfb.sort((a, b) => a - b)[Math.floor(n.ttfb.length / 2)];
    lines.push(`  ${key.padEnd(14)} ${pct(n.available, n.measured).padEnd(7)} ${n.available}/${n.connected}/${n.measured}, ${n.challenge} challenged, ${n.absent} without probe${median != null ? `, ttfb median ${median} ms` : ''}`);
  }
  return lines;
}

async function main(mode = 'local') {
  if (mode === 'report') return console.log(summarize(history(DIR)).join('\n'));
  if (!['local', 'global'].includes(mode)) throw new Error(`unknown mode: ${mode}`);
  const output = (values) => {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
  };
  // Two schedulers may fire close together: the second one does not measure.
  const minInterval = Number(process.env.MONITOR_MIN_INTERVAL_MIN ?? 0);
  if (mode === 'global' && minInterval > 0) {
    const age = minutesSinceMeasured(history(DIR), 'global');
    if (age < minInterval) {
      output({ state: 'skipped' });
      return console.log(`skipped: last measurement ${Math.round(age)} min ago`);
    }
  }
  const check = mode === 'global'
    ? await retryIfBlind(globalCheck, Number(process.env.MONITOR_RETRY_MS ?? 20_000))
    : await localCheck();
  const { entry, message, event, wentBlind, blindStreak, availability } = await record(check);
  console.log(entry.verdict, entry.path ?? '', entry.listedIps?.length ? `listed=${entry.listedIps.join(',')}` : '');
  for (const error of entry.errors ?? []) console.log(`monitor warning: ${error}`);
  if (entry.listedIps === null && entry.results.length) console.log('monitor warning: blocklist unavailable');
  for (const r of entry.results) {
    console.log(' ', `${r.country ?? ''} ${NAMES[r.asn] ?? r.network ?? ''}`.slice(0, 24).padEnd(24), `v${r.family}`, String(r.address ?? '-').padEnd(26),
      r.category, r.status ?? '', r.error ?? '', r.timings ? `ttfb=${r.timings.firstByte}` : r.ttfb != null ? `ttfb=${r.ttfb}` : '');
  }
  if (message) console.log('ALERT:', message);
  output({
    verdict: entry.verdict, state: stateOf(entry.verdict), incident: event ?? '',
    measured: !isBlind(entry.verdict), blind: wentBlind ? 'opened' : '', blind_streak: blindStreak, availability,
  });
  process.exitCode = entry.verdict === 'ok' ? 0 : 10;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2]).catch((e) => {
    console.error('monitor error:', e);
    process.exitCode = 3;
  });
}
