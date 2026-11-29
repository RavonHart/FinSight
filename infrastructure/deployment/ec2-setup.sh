#!/usr/bin/env bash
set -euo pipefail

# Bootstrap an Ubuntu 22.04/24.04 EC2 instance for FinSight Docker Compose deployment.
# Run as a sudo-enabled user (e.g. default `ubuntu` user):
#   bash infrastructure/deployment/ec2-setup.sh

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
else
  SUDO="sudo"
fi

echo "==> Configuring 2 GB swap file (prevents OOM during Docker image builds on 1-2 GB instances)..."
if [ ! -f /swapfile ]; then
  $SUDO fallocate -l 2G /swapfile
  $SUDO chmod 600 /swapfile
  $SUDO mkswap /swapfile
  $SUDO swapon /swapfile
  echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
  echo "Swap enabled:"
  free -h
else
  echo "Swap file already exists; skipping."
fi

echo "==> Installing Docker Engine & Docker Compose plugin..."
$SUDO apt-get update -y
$SUDO apt-get install -y ca-certificates curl gnupg git

$SUDO install -m 0755 -d /etc/apt/keyrings
if [ ! -f /etc/apt/keyrings/docker.asc ]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | $SUDO tee /etc/apt/keyrings/docker.asc >/dev/null
  $SUDO chmod a+r /etc/apt/keyrings/docker.asc
fi

. /etc/os-release
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  ${VERSION_CODENAME} stable" | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null

$SUDO apt-get update -y
$SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

$SUDO systemctl enable docker
$SUDO systemctl start docker

if [ -n "${USER:-}" ] && [ "$USER" != "root" ]; then
  $SUDO usermod -aG docker "$USER"
  echo "==> Added $USER to docker group. Run 'newgrp docker' or log out and back in before running docker."
fi

echo "==> EC2 setup complete. Docker version:"
$SUDO docker --version
$SUDO docker compose version
