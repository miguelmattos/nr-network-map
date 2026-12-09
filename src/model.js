// Modelo de dados comum do mapa (inspirado no devices.json do mapa doméstico).
//
// Nó:   { id, name, kind, group: 'k8s'|'onprem', cat, parent?, isGroup?, status, ip?, source, sample?, note?, attrs }
//   - parent  = caixa que contém o nó (cluster > namespace > pod). NÃO é o uplink físico.
//   - isGroup = o nó é uma caixa (cluster, namespace, site).
//   - status  = 'online' | 'idle' (visto há pouco) | 'offline' | 'na' (não monitorado)
//   - sample  = true quando o dado é de demonstração (mock)
// Aresta: { id, source, target, kind: 'link'|'runs-on'|'selects'|'routes', label?, speed? }
//   - 'link'    = ligação física/L2 (uplink, porta, velocidade em Mbps)
//   - 'runs-on' = pod -> nó do Kubernetes
//   - 'selects' = service -> pod (selector casa com os labels)
//   - 'routes'  = ingress -> service
//
// Inventário manual (NerdStorage, documento único "overrides"):
//   { [nodeId]: { name?, note?, cat?, uplink?, port?, speed? } }
//   uplink/port/speed fazem o papel de parent/port/speed do devices.json.

export const STATUS = {
  online: 'Online',
  idle: 'Visto há pouco',
  offline: 'Offline',
  na: 'Não monitorado',
};

export const MIN = 60 * 1000;

// Mesmo critério do mapa de casa: visto agora = online; visto há pouco = idle; sumiu = offline.
export function statusFromAge(ts, now = Date.now()) {
  if (!ts) return 'na';
  const age = now - ts;
  if (age < 3 * MIN) return 'online';
  if (age < 15 * MIN) return 'idle';
  return 'offline';
}

// Piora um status (nunca melhora): usado quando o dado diz "Pending", "NotReady" etc.
const RANK = { online: 0, idle: 1, offline: 2, na: 3 };
export function worst(a, b) {
  return RANK[a] >= RANK[b] ? a : b;
}

export function emptyGraph() {
  return { nodes: [], edges: [] };
}

export function mergeGraphs(...graphs) {
  const out = emptyGraph();
  const seen = new Set();
  graphs.forEach(g => {
    g.nodes.forEach(n => {
      if (!seen.has(n.id)) {
        seen.add(n.id);
        out.nodes.push(n);
      }
    });
    g.edges.forEach(e => out.edges.push(e));
  });
  return out;
}

// Aplica o inventário manual: renomeia, anota e cria os uplinks físicos (como parent/port do devices.json).
export function applyOverrides(graph, overrides = {}) {
  const ids = new Set(graph.nodes.map(n => n.id));
  const nodes = graph.nodes.map(n => {
    const o = overrides[n.id];
    if (!o) return n;
    return {
      ...n,
      name: o.name || n.name,
      note: o.note || n.note,
      cat: o.cat || n.cat,
      port: o.port || n.port,
      speed: o.speed || n.speed,
      uplink: o.uplink || n.uplink,
      edited: true,
    };
  });
  const edges = graph.edges.filter(e => !(e.kind === 'link' && overrides[e.target] && overrides[e.target].uplink));
  nodes.forEach(n => {
    const o = overrides[n.id];
    if (o && o.uplink && ids.has(o.uplink)) {
      edges.push({
        id: `link:${o.uplink}>${n.id}`,
        source: o.uplink,
        target: n.id,
        kind: 'link',
        speed: o.speed ? Number(o.speed) : undefined,
        label: linkLabel(o.port, o.speed),
      });
    }
  });
  return { nodes, edges };
}

export function linkLabel(port, speed) {
  const s = speed ? fmtSpeed(Number(speed)) : '';
  return [port, s].filter(Boolean).join(' · ');
}

export function fmtSpeed(mbps) {
  if (!mbps) return '';
  if (mbps >= 1000) return `${(mbps / 1000).toLocaleString('pt-BR')}G`;
  return `${mbps}M`;
}

export function summarize(nodes) {
  const leaf = nodes.filter(n => !n.isGroup);
  const count = s => leaf.filter(n => n.status === s).length;
  return {
    total: leaf.length,
    online: count('online'),
    idle: count('idle'),
    offline: count('offline'),
    na: count('na'),
  };
}
