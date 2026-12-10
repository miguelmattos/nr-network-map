#!/usr/bin/env bash
# Guarda a license key (INGEST - LICENSE) da New Relic FORA do repositório, em /root/.nr-lab/env (modo 600).
# A chave é digitada/colada por você (não aparece na tela nem no histórico).
# Uso (num terminal):  wsl -d Ubuntu-24.04 -u root -- bash lab/wsl/set-license.sh
set -euo pipefail
STATE=/root/.nr-lab
ENVF=$STATE/env
install -d -m 700 "$STATE"
touch "$ENVF"; chmod 600 "$ENVF"

read -rsp "Cole a license key (INGEST - LICENSE) da conta New Relic e tecle Enter: " key; echo
key=$(printf '%s' "$key" | tr -d '[:space:]')
if [[ $key == NRAK-* || $key == NRJS-* ]]; then
  echo "Essa é uma User/Browser key; a coleta precisa da INGEST - LICENSE (40 caracteres, termina em NRAL). Nada foi salvo." >&2; exit 1
fi
if [[ ${#key} -lt 32 ]]; then echo "Chave muito curta; nada foi salvo." >&2; exit 1; fi

sed -i '/^NEW_RELIC_LICENSE_KEY=/d' "$ENVF"
printf 'NEW_RELIC_LICENSE_KEY=%s\n' "$key" >> "$ENVF"
grep -q '^NR_ACCOUNT_ID=' "$ENVF" || echo 'NR_ACCOUNT_ID=3557094' >> "$ENVF"
grep -q '^NR_CLUSTER_NAME=' "$ENVF" || echo 'NR_CLUSTER_NAME=lab-local' >> "$ENVF"
# Community SNMP só do laboratório, gerada aleatoriamente e usada pelo emulador e pelo ktranslate.
grep -q '^SNMP_COMMUNITY=' "$ENVF" || echo "SNMP_COMMUNITY=lab-$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')" >> "$ENVF"
echo "Salvo em $ENVF (terminando em ...${key: -4})."
