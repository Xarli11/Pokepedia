#!/bin/sh
# Install on the Raspberry Pi: sudo ./install.sh [host ...]   (default: pokepedia.app)
# Remove:                      sudo ./install.sh --uninstall  (history is kept)
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
UNITS=/etc/systemd/system

if [ "${1:-}" = "--uninstall" ]; then
  for t in $(systemctl list-unit-files --state=enabled --no-legend 'pokepedia-*' | awk '{print $1}'); do
    systemctl disable --now "$t"
  done
  for t in "$UNITS"/timers.target.wants/pokepedia-*; do
    [ -e "$t" ] && systemctl disable --now "$(basename "$t")"
  done
  rm -f "$UNITS"/pokepedia-probe@.* "$UNITS"/pokepedia-probe-global@.*
  rm -rf /opt/pokepedia-monitor
  systemctl daemon-reload
  echo "removed; history stays in /var/lib/private/pokepedia-monitor"
  exit 0
fi

command -v node >/dev/null || { echo "node is missing: apt install nodejs" >&2; exit 1; }
[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -ge 18 ] || { echo "Node 18+ needed" >&2; exit 1; }

install -d /opt/pokepedia-monitor
install -m 0644 probe.mjs /opt/pokepedia-monitor/
install -m 0644 systemd/* "$UNITS"/
if [ ! -e /etc/pokepedia-monitor.env ]; then
  # Read by systemd as root; holds the private alert URL.
  umask 077
  printf '%s\n' '# ALERT_URL=https://ntfy.sh/a-long-private-topic' '# GLOBALPING_TOKEN=' > /etc/pokepedia-monitor.env
fi
systemctl daemon-reload
[ $# -gt 0 ] || set -- pokepedia.app
for host in "$@"; do
  systemctl enable --now "pokepedia-probe@$host.timer" "pokepedia-probe-global@$host.timer"
done
echo "installed for: $*"
echo "alerts: edit /etc/pokepedia-monitor.env   logs: journalctl -u 'pokepedia-*'"
echo "report: sudo MONITOR_DIR=/var/lib/private/pokepedia-monitor/$1 node /opt/pokepedia-monitor/probe.mjs report"
