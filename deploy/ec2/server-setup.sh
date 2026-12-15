#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu/Debian EC2 server. Safe to run again.
#   sudo bash server-setup.sh <deploy-user>
# Installs Docker, adds swap (image builds need it on small servers), rotates
# container logs, and makes the checkout directory and a read-only GitHub key.
set -euo pipefail
user="${1:?usage: sudo bash server-setup.sh <deploy-user>}"
dir=/opt/aakaario
[ "$(id -u)" = 0 ] || { echo "Run with sudo." >&2; exit 1; }
command -v apt-get >/dev/null || { echo "This script supports Ubuntu/Debian only." >&2; exit 1; }

if ! command -v docker >/dev/null; then
  . /etc/os-release
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl git gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
usermod -aG docker "$user"

if [ ! -f /etc/docker/daemon.json ]; then
  echo '{"log-driver":"json-file","log-opts":{"max-size":"20m","max-file":"5"}}' > /etc/docker/daemon.json
  systemctl restart docker
fi
systemctl enable --now docker

if [ -z "$(swapon --show)" ]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

install -d -o "$user" -g "$user" "$dir"
home="$(getent passwd "$user" | cut -d: -f6)"
key="$home/.ssh/aakaario_deploy"
if [ ! -f "$key" ]; then
  sudo -u "$user" mkdir -p "$home/.ssh"
  sudo -u "$user" ssh-keygen -q -t ed25519 -N '' -C aakaario-server -f "$key"
fi
echo
echo "Add this as a READ-ONLY deploy key on the GitHub repo (Settings > Deploy keys):"
cat "$key.pub"
echo
echo "Then log in again as $user and run:"
echo "  GIT_SSH_COMMAND='ssh -i $key -o StrictHostKeyChecking=accept-new' \\"
echo "    git clone git@github.com:AakaarIO/AakaarIO_Web.git $dir"
echo "  git -C $dir config core.sshCommand 'ssh -i $key'"
