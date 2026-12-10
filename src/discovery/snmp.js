// Descoberta on-prem via SNMP, coletado pelo ktranslate (agente de Network Performance Monitoring
// da New Relic) e gravado como Metric com instrumentation.provider = 'kentik'.
// Puro (sem nr1): recebe as linhas das consultas NRQL e devolve o grafo.
import { statusFromAge, linkLabel } from '../model.js';

// Nomes de atributo conferidos com o ktranslate v2 no laboratório (lab/, dez/2026):
//  - as métricas kentik.snmp.* trazem device_name, src_addr e provider; as de aparelho trazem também
//    SysDescr, SysObjectID e SysLocation. As kentik.ktranslate.* são a saúde do próprio coletor e ficam de fora.
//  - tags.site só existe se o aparelho tiver user_tags.site no snmp-base.yaml.
//  - LLDP (perfil com lldpRemTable/lldpLocPortTable em metric_tags, ver lab/snmp/profiles/lab-lldp.yml):
//    lldpRemSysName/lldpRemPortId com Index "timeMark.portaLocal.remIndex", e lldpLocPortId com Index "portaLocal".
//  - velocidade da porta em if_Speed (Mbps), por if_interface_name.
const KENTIK = `FROM Metric WHERE instrumentation.provider = 'kentik'`;
const WINDOW = 'SINCE 30 minutes ago LIMIT MAX';

export const SNMP_QUERIES = {
  devices: `SELECT latest(timestamp) AS ts, latest(src_addr) AS ip, latest(provider) AS provider, latest(SysDescr) AS sysDescr, latest(SysObjectID) AS oid, latest(SysLocation) AS location, latest(tags.site) AS site ${KENTIK} AND metricName LIKE 'kentik.snmp.%' AND device_name IS NOT NULL FACET device_name ${WINDOW}`,
  neighbors: `SELECT latest(timestamp) AS ts, latest(lldpRemSysName) AS remote, latest(lldpRemPortId) AS remotePort ${KENTIK} AND lldpRemSysName IS NOT NULL FACET device_name, Index ${WINDOW}`,
  localPorts: `SELECT latest(lldpLocPortId) AS port ${KENTIK} AND lldpLocPortId IS NOT NULL FACET device_name, Index ${WINDOW}`,
  ifaces: `SELECT latest(if_Speed) AS speed ${KENTIK} AND if_Speed IS NOT NULL FACET device_name, if_interface_name ${WINDOW}`,
};

// O ktranslate classifica cada aparelho num "provider" (perfil SNMP).
const KINDS = {
  'kentik-router': ['Roteador', 'router'],
  'kentik-switch': ['Switch', 'switch'],
  'kentik-firewall': ['Firewall', 'firewall'],
  'kentik-load-balancer': ['Balanceador', 'lb'],
  'kentik-wireless': ['Access point / WLC', 'wifi'],
  'kentik-wireless-controller': ['Access point / WLC', 'wifi'],
  'kentik-wap': ['Access point / WLC', 'wifi'],
  'kentik-ups': ['Nobreak', 'power'],
  'kentik-pdu': ['PDU', 'power'],
  'kentik-printer': ['Impressora', 'printer'],
  'kentik-host': ['Servidor', 'server'],
  'kentik-net-snmp': ['Servidor', 'server'], // perfil genérico Linux/net-snmp
  'kentik-nas': ['Storage / NAS', 'storage'],
};

export const ids = {
  site: s => `snmp:site:${s}`,
  device: d => `snmp:dev:${d}`,
};

const facetOf = (r, i) => (Array.isArray(r.facet) ? r.facet[i] : undefined);

// Index da lldpRemTable = lldpRemTimeMark.lldpRemLocalPortNum.lldpRemIndex
const localPortNum = index => {
  const p = String(index == null ? '' : index).split('.');
  return p.length >= 3 ? p[p.length - 2] : p[0];
};

export function buildSnmpGraph(raw, { now = Date.now(), sample = false } = {}) {
  const nodes = new Map();
  const edges = [];
  const add = n => {
    if (!nodes.has(n.id)) nodes.set(n.id, { group: 'onprem', source: 'SNMP (ktranslate)', sample, attrs: {}, ...n });
    return nodes.get(n.id);
  };

  (raw.devices || []).forEach(r => {
    const name = facetOf(r, 0) || r.device_name;
    if (!name) return;
    const site = r.site || 'On-prem';
    const parent = add({ id: ids.site(site), name: site, kind: 'Site', cat: 'site', isGroup: true, status: 'na' }).id;
    const [kind, cat] = KINDS[r.provider] || ['Aparelho SNMP', 'device'];
    add({
      id: ids.device(name), name, kind, cat, parent, ip: r.ip, status: statusFromAge(r.ts, now),
      attrs: { Perfil: r.provider, sysDescr: r.sysDescr, sysObjectID: r.oid, Local: r.location },
    });
  });

  // Nome da porta local (lldpLocPortTable) e velocidade de cada interface
  const portName = new Map();
  (raw.localPorts || []).forEach(r => portName.set(`${facetOf(r, 0)}|${facetOf(r, 1)}`, r.port));
  const ifSpeed = new Map();
  (raw.ifaces || []).forEach(r => ifSpeed.set(`${facetOf(r, 0)}|${facetOf(r, 1)}`, r.speed));

  // Ligações L2 vindas do LLDP: uma aresta por par de aparelhos (evita duplicar ida e volta)
  const seen = new Set();
  (raw.neighbors || []).forEach(r => {
    const a = facetOf(r, 0) || r.device_name;
    const b = r.remote;
    if (!a || !b || !nodes.has(ids.device(a)) || !nodes.has(ids.device(b))) return;
    const key = [a, b].sort().join('|');
    if (seen.has(key)) return;
    seen.add(key);
    const num = localPortNum(facetOf(r, 1));
    const localPort = portName.get(`${a}|${num}`) || (num ? `porta ${num}` : undefined);
    const s = ifSpeed.get(`${a}|${localPort}`);
    const speed = s ? Number(s) : undefined;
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
