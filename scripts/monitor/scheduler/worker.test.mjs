import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { alreadyRunning, tick } from './worker.mjs';

const NOW = Date.parse('2026-12-13T16:00:00Z');
const run = (minutesAgo, status = 'completed', event = 'workflow_dispatch') => ({
  created_at: new Date(NOW - minutesAgo * 60_000).toISOString(), status, event,
});
const env = { GITHUB_TOKEN: 'secret-token', GITHUB_REPOSITORY: 'o/r' };

function github(t, runs, status = 200) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body });
    if (status !== 200) return new Response('secret-token echoed', { status });
    return init.method === 'POST' ? new Response(null, { status: 204 }) : Response.json({ workflow_runs: runs });
  });
  return calls;
}

test('a recent or unfinished run blocks a new one; old, stuck and PR runs do not', () => {
  assert.equal(alreadyRunning([run(3)], NOW), true);
  assert.equal(alreadyRunning([run(20, 'in_progress')], NOW), true);
  assert.equal(alreadyRunning([run(15), run(40, 'queued')], NOW), false);
  assert.equal(alreadyRunning([run(1, 'completed', 'pull_request')], NOW), false);
});

test('dispatches the workflow on main when nothing is running', async (t) => {
  const calls = github(t, [run(15)]);
  assert.equal(await tick(env, NOW), 'dispatched');
  assert.equal(calls[1].url, 'https://api.github.com/repos/o/r/actions/workflows/monitor.yml/dispatches');
  assert.deepEqual(JSON.parse(calls[1].body), { ref: 'main', inputs: { source: 'scheduler' } });
});

test('a branch can be dispatched to validate the Worker before merging', async (t) => {
  const calls = github(t, []);
  await tick({ ...env, MONITOR_REF: 'feat/x' }, NOW);
  assert.equal(JSON.parse(calls[1].body).ref, 'feat/x');
});

test('does not dispatch twice', async (t) => {
  const calls = github(t, [run(2, 'in_progress')]);
  assert.equal(await tick(env, NOW), 'skipped');
  assert.equal(calls.length, 1);
});

test('failures surface as errors without leaking the token', async (t) => {
  github(t, [], 401);
  await assert.rejects(worker.scheduled({}, env), (e) => /HTTP 401/.test(e.message) && !e.message.includes('secret'));
  await assert.rejects(tick({}, NOW), /GITHUB_TOKEN secret is missing/);
});
