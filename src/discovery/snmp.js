// Descoberta on-prem via SNMP, coletado pelo ktranslate (agente de Network Performance Monitoring
// da New Relic) e gravado como Metric com instrumentation.provider = 'kentik'.
// Puro (sem nr1): recebe as linhas das consultas NRQL e devolve o grafo.
import { statusFromAge, linkLabel } from '../model.js';

export const SNMP_QUERIES = {
  devices: `SELECT latest(timestamp) AS ts, latest(src_addr) AS ip, latest(provider) AS provider, latest(sysDescr) AS sysDescr, latest(sys_object_id) AS oid, latest(tags.site) AS site FROM Metric WHERE instrumentation.provider = 'kentik' AND device_name IS NOT NULL FACET device_name SINCE 30 minutes ago LIMIT MAX`,
  // Vizinhos LLDP/CDP, quando o perfil SNMP do ktranslate coleta a tabela lldpRemTable.
  // Ainda experimental: os nomes dos atributos variam por perfil (ver README, próximas etapas).
  neighbors: `SELECT latest(timestamp) AS ts, latest(if_interface_name) AS localPort, latest(lldpRemSysName) AS remote, latest(lldpRemPortId) AS remotePort, latest(if_Speed) AS speed FROM Metric WHERE instrumentation.provider = 'kentik' AND lldpRemSysName IS NOT NULL FACET device_name, if_interface_name SINCE 30 minutes ago LIMIT MAX`,
};

// O ktranslate classifica cada aparelho num "provider" (perfil SNMP).
const KINDS = {
  'kentik-router': ['Roteador', 'router'],
  'kentik-switch': ['Switch', 'switch'],
  'kentik-firewall': ['Firewall', 'firewall'],
  'kentik-load-balancer': ['Balanceador', 'lb'],
  'kentik-wireless': ['Access point / WLC', 'wifi'],
  'kentik-ups': ['Nobreak', 'power'],
  'kentik-pdu': ['PDU', 'power'],
  'kentik-printer': ['Impressora', 'printer'],
  'kentik-host': ['Servidor', 'server'],
  'kentik-nas': ['Storage / NAS', 'storage'],
};

export const ids = {
  site: s => `snmp:site:${s}`,
  device: d => `snmp:dev:${d}`,
};

export function buildSnmpGraph(raw, { now = Date.now(), sample = false } = {}) {
  const nodes = new Map();
  const edges = [];
  const add = n => {
    if (!nodes.has(n.id)) nodes.set(n.id, { group: 'onprem', source: 'SNMP (ktranslate)', sample, attrs: {}, ...n });
    return nodes.get(n.id);
  };

  (raw.devices || []).forEach(r => {
    const name = Array.isArray(r.facet) ? r.facet[0] : r.device_name;
    if (!name) return;
    const site = r.site || 'On-prem';
    const parent = add({ id: ids.site(site), name: site, kind: 'Site', cat: 'site', isGroup: true, status: 'na' }).id;
    const [kind, cat] = KINDS[r.provider] || ['Aparelho SNMP', 'device'];
    add({
      id: ids.device(name), name, kind, cat, parent, ip: r.ip, status: statusFromAge(r.ts, now),
      attrs: { Perfil: r.provider, sysDescr: r.sysDescr, sysObjectID: r.oid },
    });
  });

  // Ligações L2 vindas do LLDP: uma aresta por par de aparelhos (evita duplicar ida e volta)
  const seen = new Set();
  (raw.neighbors || []).forEach(r => {
    const a = Array.isArray(r.facet) ? r.facet[0] : r.device_name;
    const b = r.remote;
    if (!a || !b || !nodes.has(ids.device(a)) || !nodes.has(ids.device(b))) return;
    const key = [a, b].sort().join('|');
    if (seen.has(key)) return;
    seen.add(key);
    const speed = r.speed ? Number(r.speed) : undefined;
    const localPort = r.localPort || (Array.isArray(r.facet) ? r.facet[1] : undefined);
    edges.push({
      id: `lldp:${key}`, source: ids.device(a), target: ids.device(b), kind: 'link', speed,
      label: linkLabel(`${localPort || '?'} ↔ ${r.remotePort || '?'}`, speed),
    });
  });

  const list = [...nodes.values()];
  list.filter(n => n.isGroup).forEach(g => {
    const kids = list.filter(n => n.parent === g.id);
    g.childCount = kids.length;
    const live = kids.filter(k => k.status !== 'na');
    if (live.length) g.status = live.some(k => k.status === 'offline') ? 'offline' : live.some(k => k.status === 'idle') ? 'idle' : 'online';
  });
  return { nodes: list, edges };
}
