# Availability monitor

`probe.mjs` needs only Node 18+ and no dependencies. Run it on a machine that
reaches the internet through a **Spanish residential ISP**: datacenter monitors
do not see the ISP blocks (see `docs/audits/production-availability-diagnostic.md`).

| Mode | What it checks | Timer |
|---|---|---|
| (none) | From this line: every A/AAAA address (LAN and public resolver), TCP, TLS, HTTP, TTFB; control sites; hayahora.futbol blocklist | 5 min |
| `global` | Globalping: Movistar, Orange, Vodafone, DIGI, MásMóvil, US, DE; IPv4 and IPv6; DNS, TCP, TLS, TTFB | 15 min |
| `report` | Incidents, duration, blocklist agreement, availability per operator | on demand |

## Raspberry Pi 5 (systemd)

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

- History: one `checks-YYYY-MM.jsonl` per month; past months are gzipped and six
  are kept (`MONITOR_KEEP_MONTHS`). Text output goes to the journal.
- An incident opens after two failed checks in a row and closes on the first good
  one, each with an alert. An alert that cannot be delivered is retried on the
  next run.
- `line-down` (control sites fail too) never opens an incident.
- A Cloudflare challenge (403 with `cf-mitigated`) counts as reachable: datacenter
  probes get them. It is still printed and logged.
- Globalping allows 250 tests per hour without an account; each `global` run uses
  up to 14 per host, so four hosts is the most at this interval. Hosting a
  Globalping probe on the same Pi (Docker) earns extra credits.
- A home line only shows its own ISP; the `global` mode covers the others.
- hayahora.futbol asks for reasonable use: keep the 5-minute interval or longer.

Tests: `node --test scripts/monitor/probe.test.mjs`
