#!/usr/bin/env bash
# Derruba o laboratório (como root no WSL). Os dados locais em /root/.nr-lab (chave, community,
# snmp-base.yaml descoberto) são mantidos; use --purge para apagá-los também.
# Uso: wsl -d Ubuntu-24.04 -u root -- bash lab/wsl/down.sh [--purge]
set -uo pipefail
LAB=$(cd "$(dirname "$0")/.." && pwd)
export LAB_STATE=/root/.nr-lab NEW_RELIC_LICENSE_KEY=x NR_ACCOUNT_ID=0

echo "==> parando SNMP (snmpsim + ktranslate)"
(cd "$LAB/snmp" && docker compose down --remove-orphans)
echo "==> apagando cluster kind lab-local"
kind delete cluster --name lab-local
if [[ ${1:-} == --purge ]]; then
  echo "==> apagando $LAB_STATE"
  rm -rf "$LAB_STATE"
fi
