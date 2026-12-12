# Availability monitor

`probe.mjs` needs only Node 18+ and no dependencies. Datacenter monitors do not
see the Spanish ISP blocks, so the checks go through Globalping probes hosted on
those networks.

| Mode | What it checks |
|---|---|
| `global` | Globalping: Movistar, Orange, Vodafone, DIGI, MásMóvil, US, DE; IPv4 and IPv6; content, DNS, TCP, TLS, TTFB |
| (none) | From this machine's line: every A/AAAA address, control sites, hayahora.futbol blocklist |
| `report` | Incidents, duration, blocklist agreement, availability per operator |

## Scheduled runs (GitHub Actions, free)

`.github/workflows/monitor.yml` runs `global` every 15 minutes (GitHub may delay
or skip scheduled runs, and disables schedules after 60 days without repository
activity).

A run fails, and GitHub sends an e-mail, only for:

| Error title | Meaning |
|---|---|
| Availability incident | The site failed two checks in a row |
| Monitor failure | The script crashed, or two runs in a row could not measure anything |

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

Tests: `node --test scripts/monitor/probe.test.mjs`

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
