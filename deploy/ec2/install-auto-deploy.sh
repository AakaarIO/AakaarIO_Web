#!/usr/bin/env bash
# Install the timer that keeps the live site on the newest `main`.
#   sudo deploy/ec2/install-auto-deploy.sh [user]      (default user: ubuntu)
# Check:   systemctl list-timers aakaario-autodeploy
# Log:     tail -f ~/aakaario-autodeploy.log
# Pause:   sudo systemctl stop aakaario-autodeploy.timer
set -euo pipefail
USER_NAME="${1:-ubuntu}"
HOME_DIR="$(getent passwd "$USER_NAME" | cut -d: -f6)"

cat >/etc/systemd/system/aakaario-autodeploy.service <<EOF
[Unit]
Description=Deploy the newest main of AakaarIO if it isn't live yet
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
User=$USER_NAME
Environment=HOME=$HOME_DIR
ExecStart=/opt/aakaario/deploy/ec2/auto-deploy.sh
TimeoutStartSec=45min
EOF

cat >/etc/systemd/system/aakaario-autodeploy.timer <<'EOF'
[Unit]
Description=Check for a new AakaarIO main every 5 minutes

[Timer]
OnBootSec=3min
OnUnitActiveSec=5min
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now aakaario-autodeploy.timer
systemctl list-timers aakaario-autodeploy.timer --no-pager
