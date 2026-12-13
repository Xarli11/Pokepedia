# Availability monitor

`probe.mjs` needs only Node 18+ and no dependencies. Datacenter monitors do not
see the Spanish ISP blocks, so the checks go through Globalping probes hosted on
those networks.

| Mode | What it checks |
|---|---|
| `global` | Globalping: Movistar, Orange, Vodafone, DIGI, MásMóvil, US, DE; IPv4 and IPv6; content, DNS, TCP, TLS, TTFB |
| (none) | From this machine's line: every A/AAAA address, control sites, hayahora.futbol blocklist |
| `report` | Incidents, duration, blocklist agreement, availability per operator |

## Scheduled runs

A Cloudflare Worker (`scheduler/`, free plan, Cron Trigger every 15 minutes)
starts `.github/workflows/monitor.yml`. The workflow's own `schedule` stays as a
fallback, but GitHub skips most of those runs (one of about 75 expected on
2026-12-13). Automatic runs skip the measurement if another one measured less
than 10 minutes ago; manual runs always measure.

| State | Verdicts | Run |
|---|---|---|
| up | `ok` | green |
| outage | `partial:…`, `down:…` | fails when the incident opens: **Availability incident** |
| challenge | `challenged:…` | from Spain, fails when the incident opens: **Challenge incident** |
| no measurement | `no-data`, `no-probes`, `no-quota` | retried once; warning; fails once on the second run in a row: **Monitor problem, not an outage** |
| partial measurement | `incomplete:…` | green with a warning |

A script crash fails every run until it is fixed.

Alerts are sent once per episode. An incident closes after two healthy checks in
a row, so partial outages do not reopen it. When a probe cannot reach the site,
the same probe is asked for an unrelated site: if that fails too, the probe is
ignored (7 extra tests, only in that case).

### Free limits and secrets

| Service | Free limit | Use |
|---|---|---|
| GitHub Actions | standard runners are free for public repositories | one run per 15 min |
| Cloudflare Workers | 100,000 requests/day, 5 Cron Triggers per account, 10 ms CPU | 96 ticks/day, 1 trigger |
| Globalping | 250 tests/hour per IP, 500 with a free account token | 112/hour, about 140 during a block |
| healthchecks.io | 20 checks | 2 |

- The GitHub token can also cancel runs, delete logs and disable workflows of this
  repository, but cannot change code. Limit it to this repository and give it an
  expiry date. The Worker has no public URL and never logs the token.
- Run history and reports are artifacts of a public repository: keep secrets out.

### What a green run means

Only that the workflow worked. The first line of each summary says what is known
about the site: `AVAILABILITY CONFIRMED`, `INCIDENT OPEN`, `NOT CONFIRMED` or
`NOT MEASURED`.

Set the secret `SITE_STATUS_URL` to a second external check (period 15 min,
grace 45 min) for a status that is up only with confirmed availability: it is
pinged when confirmed, `<url>/fail` while an incident is open, and not at all
otherwise. It notifies on changes only.

### Alerts for runs that never happen

A failed run cannot report that nothing ran. Set the repository secret
`HEARTBEAT_URL` to a check in an external dead man's switch (for example the
free plan of healthchecks.io: period 15 min, grace 45 min). Every live run of
`pokepedia.app` pings it, or `<url>/fail` from the second blind run in a row. Without
the secret the run only warns. The report also shows gaps between measurements.

### Deploying the scheduler

To validate it before merging, deploy it pointing at the branch:
`npx wrangler deploy --var MONITOR_REF:<branch>`. After merging, deploy again
without `--var`, so it starts `main`.

1. GitHub → Settings → Developer settings → Fine-grained token: this repository
   only, **Actions: Read and write**, with an expiry date (renew it: the
   heartbeat warns when it stops working).
2. From `scripts/monitor/scheduler/`: `npx wrangler login`, `npx wrangler deploy`,
   `npx wrangler secret put GITHUB_TOKEN`.
3. After 30 minutes the Actions tab should show two runs. Recommended: the secret
   `GLOBALPING_TOKEN` (free account), so runners do not share an anonymous quota.

To stop it: `npx wrangler delete` in the same folder.

Downloadable from each run (Actions → the run → Artifacts):
`monitor-latest-<host>` (report and history, 5 days) and, once a day,
`monitor-daily-<host>` (kept 90 days). If the cache is lost, the history is
recovered from the latest artifact.

Hosts: repository variable `MONITOR_HOSTS`, a JSON array (default
`["pokepedia.app","pokepedia-ean.pages.dev"]`). Each host uses 14 Globalping
tests per run; up to four fit in the anonymous quota.

Test the notifications: run the workflow by hand with `simulate` set to
`incident` or `monitor-error`. Nothing is added to the history.

## Behaviour

- **Categories** per response: `ok` (GET returned the expected content), `challenge`,
  `redirect`, `http-error`, `bad-content` (error page or wrong page with 200),
  `noindex` (production only), `unreachable`, `no-probe`. Only `ok` counts as
  available. `HEAD` is not used to judge a page.
- One path per run, in turn: two Pokémon pages, home, a move, sitemap, robots.txt.
- An incident opens after two bad checks in a row and closes on the first healthy
  one. Missing probes or quota neither open nor close it. A challenge seen only
  abroad is reported as `challenged:abroad`, not as an outage.
- Alerts that cannot be delivered are retried on the next run.
- History: one `checks-YYYY-MM.jsonl` per month; past months are gzipped and six
  are kept (`MONITOR_KEEP_MONTHS`). Writes and rotation are locked per directory.
- Globalping allows 250 tests per hour per IP without an account. The quota is read
  before each run (14 tests per host); IPv6 is skipped, and then the whole run,
  when it is not enough. `GLOBALPING_TOKEN` (free account) gives an own quota.
- hayahora.futbol asks for reasonable use: keep the interval at 15 minutes or more.
- Exit code: 0 available, 10 check ran and found something else, other: the
  monitor failed.

Tests: `node --test scripts/monitor/probe.test.mjs scripts/monitor/scheduler/worker.test.mjs`

## Optional, not in use: a Raspberry Pi on a residential line

```sh
sudo apt install nodejs
# copy this folder to the Pi, then:
sudo ./install.sh pokepedia.app pokepedia-ean.pages.dev
sudo nano /etc/pokepedia-monitor.env          # ALERT_URL
journalctl -u 'pokepedia-*' -f
sudo MONITOR_DIR=/var/lib/private/pokepedia-monitor/pokepedia.app \
  node /opt/pokepedia-monitor/probe.mjs report
```

Add `test.pokepedia.app` to the `install.sh` arguments once it exists.
