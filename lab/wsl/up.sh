#!/usr/bin/env bash
# Sobe o laboratório inteiro dentro do WSL (como root):
#   cluster kind "lab-local" + Traefik + cargas da loja + nri-bundle da New Relic,
#   6 agentes SNMP simulados (snmpsim) + ktranslate.
# Uso: wsl -d Ubuntu-24.04 -u root -- bash lab/wsl/up.sh [k8s|snmp]   (sem argumento = tudo)
set -euo pipefail
LAB=$(cd "$(dirname "$0")/.." && pwd)
export LAB_STATE=/root/.nr-lab
ENVF=$LAB_STATE/env
WHAT=${1:-all}

log() { echo "==> $*"; }
[[ -s $ENVF ]] || { echo "Falta $ENVF: rode antes lab/wsl/set-license.sh" >&2; exit 1; }
set -a; . "$ENVF"; set +a
: "${NEW_RELIC_LICENSE_KEY:?}" "${NR_ACCOUNT_ID:?}" "${SNMP_COMMUNITY:?}"
NR_CLUSTER_NAME=${NR_CLUSTER_NAME:-lab-local}

systemctl start docker 2>/dev/null || service docker start >/dev/null

up_k8s() {
  if ! kind get clusters 2>/dev/null | grep -qx lab-local; then
    log "criando cluster kind lab-local"
    kind create cluster --config "$LAB/k8s/kind-config.yaml" --wait 120s
  fi
  kubectl config use-context kind-lab-local >/dev/null

  helm repo add traefik https://traefik.github.io/charts >/dev/null 2>&1 || true
  helm repo add newrelic https://helm-charts.newrelic.com >/dev/null 2>&1 || true
  helm repo update >/dev/null

  log "Traefik (ingress controller, NodePort 30080 -> localhost:8080 no WSL)"
  helm upgrade --install traefik traefik/traefik -n traefik --create-namespace --wait \
    -f "$LAB/k8s/traefik-values.yaml" >/dev/null

  log "cargas de exemplo (namespace loja)"
  kubectl apply -f "$LAB/k8s/demo-apps.yaml" >/dev/null

  log "integração Kubernetes da New Relic (nri-bundle, cluster $NR_CLUSTER_NAME)"
  kubectl create namespace newrelic --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  out=$(kubectl -n newrelic create secret generic newrelic-license \
    --from-file=license=<(printf '%s' "$NEW_RELIC_LICENSE_KEY") --dry-run=client -o yaml | kubectl apply -f -)
  # chave trocada: reinicia os pods da New Relic para lerem a nova
  if [[ $out == *configured* ]]; then kubectl -n newrelic delete pod --all --wait=false >/dev/null; fi
  helm upgrade --install newrelic-bundle newrelic/nri-bundle -n newrelic \
    -f "$LAB/k8s/nri-values.yaml" --set global.cluster="$NR_CLUSTER_NAME" >/dev/null
  kubectl -n loja rollout status deploy --timeout=180s >/dev/null
  kubectl get pods -A -o wide | grep -Ev 'kube-system' || true
}

up_snmp() {
  log "emulador SNMP (snmpsim) + ktranslate"
  install -d -m 700 "$LAB_STATE/snmpsim"
  cd "$LAB/snmp"
  docker compose build -q
  docker run --rm -v "$LAB/snmp:/src:ro" -v "$LAB_STATE/snmpsim:/out" --entrypoint python nr-lab/snmpsim:local \
    /usr/local/bin/gen_snmprec.py /src/topology.json /out "$SNMP_COMMUNITY"
  chmod -R a+rX "$LAB_STATE/snmpsim"
  if [[ ! -s $LAB_STATE/snmp-base.yaml ]]; then
    sed "s|\${SNMP_COMMUNITY}|$SNMP_COMMUNITY|g" "$LAB/snmp/snmp-base.template.yaml" > "$LAB_STATE/snmp-base.yaml"
  fi
  # o ktranslate roda como uid 1000 e reescreve o arquivo com os aparelhos descobertos
  chown 1000:1000 "$LAB_STATE/snmp-base.yaml"; chmod 600 "$LAB_STATE/snmp-base.yaml"
  docker compose up -d --pull missing
  docker compose ps --format 'table {{.Name}}\t{{.Status}}'
}

case $WHAT in
  k8s) up_k8s ;;
  snmp) up_snmp ;;
  all) up_k8s; up_snmp ;;
  *) echo "uso: $0 [k8s|snmp]" >&2; exit 2 ;;
esac
log "pronto"
