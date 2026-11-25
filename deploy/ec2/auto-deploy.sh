#!/usr/bin/env bash
# Keep the live site on the newest `main`: fetch origin, and when main has a
# commit that isn't deployed yet, deploy it. Run by the aakaario-autodeploy
# systemd timer every few minutes (see install-auto-deploy.sh).
#
# - one run at a time (flock), so a slow build is never started twice;
# - a commit whose deploy failed (deploy.sh rolled back) is not retried until
#   main moves on, so a broken push can't cause a rebuild loop;
# - origin is whatever the checkout points at: GitHub once the deploy key is
#   added, or the bare repo a dev machine pushes to until then.
set -euo pipefail

APP=/opt/aakaario
STATE="$HOME/.aakaario-deployed"
FAILED="$HOME/.aakaario-autodeploy-failed"
LOG="$HOME/aakaario-autodeploy.log"

exec 9>"$HOME/.aakaario-autodeploy.lock"
flock -n 9 || exit 0

cd "$APP"
git fetch -q origin main
want="$(git rev-parse origin/main)"
have="$(cat "$STATE" 2>/dev/null || true)"

[ "$want" = "$have" ] && exit 0
[ "$want" = "$(cat "$FAILED" 2>/dev/null || true)" ] && exit 0

echo "$(date -Is) deploying $want (live: ${have:-none})" >>"$LOG"
if "$APP/deploy/ec2/deploy.sh" "$want" >>"$LOG" 2>&1; then
  rm -f "$FAILED"
  echo "$(date -Is) live on $want" >>"$LOG"
else
  echo "$want" >"$FAILED"
  echo "$(date -Is) deploy of $want FAILED; rolled back, waiting for a new commit" >>"$LOG"
fi
# keep the log from growing without bound
tail -n 5000 "$LOG" >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
