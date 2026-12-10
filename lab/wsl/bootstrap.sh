#!/usr/bin/env bash
# Instala, dentro do Ubuntu do WSL, o que o laboratório precisa:
# Docker Engine + compose (apt oficial docker.com), kubectl (dl.k8s.io), kind e helm (releases oficiais no GitHub).
# Roda como root:  wsl -d Ubuntu-24.04 -u root -- bash lab/wsl/bootstrap.sh
# Idempotente: o que já estiver instalado é mantido.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
ARCH=amd64

log() { echo "==> $*"; }

if ! command -v docker >/dev/null; then
  log "Docker Engine (download.docker.com)"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg >/dev/null
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$ARCH signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi
systemctl enable --now docker >/dev/null 2>&1 || service docker start

# kind roda vários "nós" Kubernetes como containers: precisa de mais inotify que o padrão.
cat > /etc/sysctl.d/99-nr-lab.conf <<'EOF'
fs.inotify.max_user_watches = 524288
fs.inotify.max_user_instances = 512
EOF
sysctl -q --system || true

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

if ! command -v kubectl >/dev/null; then
  v=$(curl -fsSL https://dl.k8s.io/release/stable.txt)
  log "kubectl $v"
  curl -fsSLo "$tmp/kubectl" "https://dl.k8s.io/release/$v/bin/linux/$ARCH/kubectl"
  echo "$(curl -fsSL "https://dl.k8s.io/release/$v/bin/linux/$ARCH/kubectl.sha256")  $tmp/kubectl" | sha256sum -c --quiet
  install -m 0755 "$tmp/kubectl" /usr/local/bin/kubectl
fi

if ! command -v kind >/dev/null; then
  log "kind (última release)"
  base=https://github.com/kubernetes-sigs/kind/releases/latest/download
  curl -fsSLo "$tmp/kind" "$base/kind-linux-$ARCH"
  echo "$(curl -fsSL "$base/kind-linux-$ARCH.sha256sum" | awk '{print $1}')  $tmp/kind" | sha256sum -c --quiet
  install -m 0755 "$tmp/kind" /usr/local/bin/kind
fi

if ! command -v helm >/dev/null; then
  v=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/helm/helm/releases/latest | sed 's#.*/tag/##')
  log "helm $v"
  curl -fsSLo "$tmp/helm.tgz" "https://get.helm.sh/helm-$v-linux-$ARCH.tar.gz"
  echo "$(curl -fsSL "https://get.helm.sh/helm-$v-linux-$ARCH.tar.gz.sha256sum" | awk '{print $1}')  $tmp/helm.tgz" | sha256sum -c --quiet
  tar -xzf "$tmp/helm.tgz" -C "$tmp"
  install -m 0755 "$tmp/linux-$ARCH/helm" /usr/local/bin/helm
fi

log "versões"
docker --version; docker compose version; kubectl version --client | head -1; kind version; helm version --short
