// Descoberta de Kubernetes a partir da integração Kubernetes da New Relic (nri-kubernetes),
// que lê a API do cluster e o kubelet e grava K8s*Sample no NRDB.
// Este arquivo é puro (sem nr1): recebe as linhas das consultas NRQL e devolve o grafo.
import { statusFromAge, worst } from '../model.js';

const WINDOW = 'SINCE 30 minutes ago';

// Cada consulta vira um alias no NerdGraph (ver sources.js).
export const K8S_QUERIES = {
  nodes: `SELECT latest(timestamp) AS ts, latest(condition.Ready) AS ready, latest(allocatableCpuCores) AS cpu, latest(allocatableMemoryBytes) AS mem FROM K8sNodeSample FACET clusterName, nodeName ${WINDOW} LIMIT MAX`,
  pods: `SELECT latest(timestamp) AS ts, latest(status) AS status, latest(podIP) AS ip, latest(nodeName) AS node, latest(createdKind) AS ownerKind, latest(createdBy) AS owner FROM K8sPodSample FACET clusterName, namespaceName, podName ${WINDOW} LIMIT MAX`,
  // Labels dos pods (para casar com o selector dos services). Janela curta por causa do LIMIT MAX (5000 eventos).
  podLabels: `SELECT * FROM K8sPodSample SINCE 2 minutes ago LIMIT MAX`,
  services: `SELECT * FROM K8sServiceSample SINCE 10 minutes ago LIMIT MAX`,
  namespaces: `SELECT latest(timestamp) AS ts, latest(status) AS status FROM K8sNamespaceSample FACET clusterName, namespaceName ${WINDOW} LIMIT MAX`,
};

const prefixed = (row, prefix) => {
  const out = {};
  Object.keys(row || {}).forEach(k => {
    if (k.startsWith(prefix) && row[k] != null && row[k] !== '') out[k.slice(prefix.length)] = String(row[k]);
  });
  return out;
};

// Fica só com o evento mais recente de cada chave.
const latestBy = (rows, keyOf) => {
  const m = new Map();
  (rows || []).forEach(r => {
    const k = keyOf(r);
    if (!k) return;
    const cur = m.get(k);
    if (!cur || (r.timestamp || 0) > (cur.timestamp || 0)) m.set(k, r);
  });
  return m;
};

const facet = (row, i) => (Array.isArray(row.facet) ? row.facet[i] : undefined);

export const ids = {
  cluster: c => `k8s:cluster:${c}`,
  node: (c, n) => `k8s:node:${c}:${n}`,
  ns: (c, ns) => `k8s:ns:${c}:${ns}`,
  pod: (c, ns, p) => `k8s:pod:${c}:${ns}:${p}`,
  svc: (c, ns, s) => `k8s:svc:${c}:${ns}:${s}`,
  ing: (c, ns, i) => `k8s:ing:${c}:${ns}:${i}`,
};

function podStatus(phase, ts, now) {
  let s = statusFromAge(ts, now);
  if (phase === 'Pending') s = worst(s, 'idle');
  if (phase === 'Failed' || phase === 'Unknown') s = 'offline';
  if (phase === 'Succeeded') s = 'na'; // job que terminou: não é falha, só não está rodando
  return s;
}

/**
 * @param raw { nodes, pods, podLabels, services, namespaces, ingresses? } linhas de cada consulta
 * @param opts { now, sample }
 */
export function buildK8sGraph(raw, { now = Date.now(), sample = false } = {}) {
  const nodes = new Map();
  const edges = [];
  const add = n => {
    if (!nodes.has(n.id)) nodes.set(n.id, { group: 'k8s', source: 'Kubernetes', sample, attrs: {}, ...n });
    return nodes.get(n.id);
  };
  const cluster = c => {
    if (!c) return null;
    return add({ id: ids.cluster(c), name: c, kind: 'Cluster', cat: 'cluster', isGroup: true, status: 'na' }).id;
  };
  const namespace = (c, ns, extra = {}) => {
    const parent = cluster(c);
    return add({ id: ids.ns(c, ns), name: ns, kind: 'Namespace', cat: 'namespace', isGroup: true, parent, status: 'na', ...extra }).id;
  };

  // Nós do cluster
  (raw.nodes || []).forEach(r => {
    const c = facet(r, 0) ?? r.clusterName;
    const n = facet(r, 1) ?? r.nodeName;
    if (!c || !n) return;
    let status = statusFromAge(r.ts, now);
    const ready = r.ready;
    if (ready === 0 || ready === false || ready === 'False') status = worst(status, 'offline');
    add({
      id: ids.node(c, n), name: n, kind: 'Nó (node)', cat: 'node', parent: cluster(c), status,
      attrs: { CPU: r.cpu != null ? `${r.cpu} cores` : undefined, Memória: r.mem ? `${Math.round(r.mem / 2 ** 30)} GiB` : undefined, Ready: ready },
    });
  });

  // Namespaces
  (raw.namespaces || []).forEach(r => {
    const c = facet(r, 0) ?? r.clusterName;
    const ns = facet(r, 1) ?? r.namespaceName;
    if (c && ns) namespace(c, ns, { attrs: { Fase: r.status } });
  });

  // Labels dos pods
  const labels = new Map();
  latestBy(raw.podLabels, r => r.clusterName && r.namespaceName && r.podName && ids.pod(r.clusterName, r.namespaceName, r.podName))
    .forEach((r, id) => labels.set(id, prefixed(r, 'label.')));

  // Pods
  (raw.pods || []).forEach(r => {
    const c = facet(r, 0) ?? r.clusterName;
    const ns = facet(r, 1) ?? r.namespaceName;
    const p = facet(r, 2) ?? r.podName;
    if (!c || !ns || !p) return;
    const parent = namespace(c, ns);
    const id = ids.pod(c, ns, p);
    add({
      id, name: p, kind: 'Pod', cat: 'pod', parent, ip: r.ip, status: podStatus(r.status, r.ts, now),
      attrs: { Fase: r.status, Nó: r.node, Dono: r.owner ? `${r.ownerKind || ''} ${r.owner}`.trim() : undefined },
      labels: labels.get(id) || {},
    });
    if (r.node && nodes.has(ids.node(c, r.node))) {
      edges.push({ id: `runs:${id}`, source: id, target: ids.node(c, r.node), kind: 'runs-on' });
    }
  });

  // Services -> pods (selector casa com os labels)
  const podsByNs = new Map();
  nodes.forEach(n => {
    if (n.cat === 'pod') {
      if (!podsByNs.has(n.parent)) podsByNs.set(n.parent, []);
      podsByNs.get(n.parent).push(n);
    }
  });
  latestBy(raw.services, r => r.clusterName && r.namespaceName && r.serviceName && ids.svc(r.clusterName, r.namespaceName, r.serviceName))
    .forEach((r, id) => {
      const parent = namespace(r.clusterName, r.namespaceName);
      const selector = prefixed(r, 'selector.');
      add({
        id, name: r.serviceName, kind: 'Service', cat: 'service', parent, ip: r.clusterIP || r.loadBalancerIP,
        status: statusFromAge(r.timestamp, now),
        attrs: { Tipo: r.specType, 'Cluster IP': r.clusterIP, 'LB IP': r.loadBalancerIP, Selector: Object.entries(selector).map(([k, v]) => `${k}=${v}`).join(', ') || undefined },
      });
      const keys = Object.keys(selector);
      if (!keys.length) return;
      (podsByNs.get(parent) || []).forEach(pod => {
        if (keys.every(k => pod.labels && pod.labels[k] === selector[k])) {
          edges.push({ id: `sel:${id}>${pod.id}`, source: id, target: pod.id, kind: 'selects' });
        }
      });
    });

  // Ingress (a integração padrão não coleta; vem do mock ou de uma fonte futura)
  (raw.ingresses || []).forEach(r => {
    const parent = namespace(r.clusterName, r.namespaceName);
    const id = ids.ing(r.clusterName, r.namespaceName, r.ingressName);
    add({ id, name: r.ingressName, kind: 'Ingress', cat: 'ingress', parent, ip: r.host, status: statusFromAge(r.timestamp, now), attrs: { Host: r.host } });
    (r.backends || []).forEach(svc => {
      const t = ids.svc(r.clusterName, r.namespaceName, svc);
      if (nodes.has(t)) edges.push({ id: `rt:${id}>${t}`, source: id, target: t, kind: 'routes' });
    });
  });

  // Status das caixas = pior status entre os filhos "vivos"
  const list = [...nodes.values()];
  list.filter(n => n.isGroup).forEach(g => {
    const kids = list.filter(n => n.parent === g.id && !n.isGroup && n.status !== 'na');
    g.childCount = list.filter(n => n.parent === g.id).length;
    if (kids.length) g.status = kids.some(k => k.status === 'offline') ? 'offline' : kids.some(k => k.status === 'idle') ? 'idle' : 'online';
  });

  return { nodes: list, edges };
}
