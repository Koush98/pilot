#!/usr/bin/env bash
# Local checks only. Journal entries are not a substitute for off-server alerts.
set -uo pipefail
failed=0
problem() { printf 'FAIL: %s\n' "$*" >&2; failed=1; }
for unit in pilot-api pilot-web nginx pilot-postgres-backup.timer certbot.timer; do
  systemctl is-active --quiet "$unit" || problem "$unit is not active"
done
curl --max-time 10 --fail --silent http://127.0.0.1:5088/health/ready >/dev/null || problem 'API readiness check failed'
curl --max-time 10 --fail --silent http://127.0.0.1:3000/support >/dev/null || problem 'Web health check failed'
used=$(df -P / | awk 'NR==2 {gsub(/%/, "", $5); print $5}')
[[ "$used" =~ ^[0-9]+$ ]] && (( used < 85 )) || problem 'Root disk usage is 85% or more or could not be read'
latest=$(find /var/backups/pilot/postgres -maxdepth 1 -type f -name 'pilot-*.dump' -mmin -2160 -print -quit 2>/dev/null)
[[ -n "$latest" ]] || problem 'No scheduled database backup found in the past 36 hours'
openssl x509 -checkend 1209600 -noout -in /etc/letsencrypt/live/mypilot.in/fullchain.pem >/dev/null 2>&1 || problem 'TLS certificate expires within 14 days or could not be read'
if (( failed )); then exit 1; fi
rm -f /run/pilot-health-alert.sent
printf 'Pilot local health checks passed.\n'
