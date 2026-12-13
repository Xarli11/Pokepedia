// Cloudflare Worker with a Cron Trigger. It only starts the monitor workflow:
// GitHub's own schedule skips most runs. Measuring, history and alerts stay in
// the workflow. See README.md.

const WORKFLOW = 'monitor.yml';
const RECENT_MS = 8 * 60_000; // another run this young is the one for this tick
const STUCK_MS = 30 * 60_000; // older unfinished runs do not block new ones

/** True if a live run has just been started or is still going. */
export function alreadyRunning(runs, now) {
  return runs.some((run) => {
    if (run.event === 'pull_request') return false;
    const age = now - Date.parse(run.created_at);
    return age < RECENT_MS || (run.status !== 'completed' && age < STUCK_MS);
  });
}

export async function tick(env, now = Date.now()) {
  if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN secret is missing');
  const api = async (path, init) => {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${WORKFLOW}${path}`, {
      ...init,
      signal: AbortSignal.timeout(10_000),
      headers: {
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'pokepedia-monitor-scheduler',
        'x-github-api-version': '2022-11-28',
      },
    });
    // The status only: an error body could echo request details into the logs.
    if (!res.ok) throw new Error(`GitHub ${init?.method ?? 'GET'} ${path.split('?')[0]}: HTTP ${res.status}`);
    return res;
  };
  const { workflow_runs: runs } = await (await api('/runs?per_page=10')).json();
  if (alreadyRunning(runs, now)) return 'skipped';
  await api('/dispatches', { method: 'POST', body: JSON.stringify({ ref: env.MONITOR_REF || 'main', inputs: { source: 'scheduler' } }) });
  return 'dispatched';
}

export default {
  // A thrown error marks the Cron Trigger invocation as failed in the dashboard.
  async scheduled(_event, env) {
    console.log(await tick(env));
  },
};
