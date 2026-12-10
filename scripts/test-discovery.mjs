// Teste rápido da descoberta (sem nr1): roda os builders com os dados de exemplo.
// Uso: npm test
import assert from 'node:assert/strict';
import { buildK8sGraph } from '../src/discovery/k8s.js';
import { buildSnmpGraph } from '../src/discovery/snmp.js';
import { mockK8s, mockSnmp } from '../src/discovery/mock.js';
import { applyOverrides, mergeGraphs, summarize } from '../src/model.js';

const k = buildK8sGraph(mockK8s(), { sample: true });
const s = buildSnmpGraph(mockSnmp(), { sample: true });
const cnt = (g, kind) => g.edges.filter(e => e.kind === kind).length;
const status = id => k.nodes.find(n => n.id === id).status;

assert.equal(k.nodes.filter(n => n.cat === 'pod').length, 9);
assert.equal(cnt(k, 'selects'), 7, 'service -> pod pelo selector');
assert.equal(cnt(k, 'routes'), 3, 'ingress -> service');
assert.equal(status('k8s:pod:demo-prod-sp:loja:pagamento-6b-z9'), 'idle', 'Pending = visto há pouco');
assert.equal(status('k8s:pod:demo-prod-sp:batch:relatorio-28511-q'), 'offline', 'Failed = offline');
assert.equal(s.nodes.filter(n => !n.isGroup).length, 14);
assert.equal(cnt(s, 'link'), 13, 'um link por par LLDP');

// Ingress no formato real: kube_ingress_path com FACET cluster_name, namespace, ingress, service_name
const t0 = Date.now();
const k8sLab = buildK8sGraph({
  services: ['web', 'api', 'cache'].map(n => ({ timestamp: t0, clusterName: 'lab-local', namespaceName: 'loja', serviceName: n, 'selector.app': n })),
  ingresses: [
    { facet: ['lab-local', 'loja', 'loja-ingress', 'api'], ts: t0, host: 'loja.lab.local', paths: ['/api'] },
    { facet: ['lab-local', 'loja', 'loja-ingress', 'web'], ts: t0, host: 'loja.lab.local', paths: ['/'] },
  ],
});
const ing = k8sLab.nodes.find(n => n.id === 'k8s:ing:lab-local:loja:loja-ingress');
assert.ok(ing, 'um nó por ingress');
assert.equal(ing.attrs.Rotas, '/ → web, /api → api');
assert.deepEqual(k8sLab.edges.filter(e => e.kind === 'routes').map(e => e.target).sort(), ['k8s:svc:lab-local:loja:api', 'k8s:svc:lab-local:loja:web']);

const fw = s.edges.find(e => e.id === 'lldp:fw-borda-01|rt-core-01');
assert.equal(fw.label, 'port2 ↔ Gi0/0 · 10G', 'porta local via lldpLocPortId + velocidade via if_Speed');

// Linhas no formato que o ktranslate do laboratório envia (lab/, conferido no NRDB)
const lab = buildSnmpGraph({
  devices: [
    { facet: ['sw-core'], ts: Date.now(), ip: '172.30.0.13', provider: 'kentik-switch', sysDescr: 'C9300-48P', oid: '.1.3.6.1.4.1.9.1.2686', location: 'Lab Local - Rack 1' },
    { facet: ['sw-acc-02'], ts: Date.now(), ip: '172.30.0.15', provider: 'kentik-switch' },
    { facet: ['srv-app01'], ts: Date.now(), ip: '172.30.0.16', provider: 'kentik-net-snmp' },
  ],
  neighbors: [
    { facet: ['sw-acc-02', '0.2.1'], ts: Date.now(), remote: 'sw-core', remotePort: 'Gi1/0/2' },
    { facet: ['sw-core', '0.2.1'], ts: Date.now(), remote: 'sw-acc-02', remotePort: 'Gi1/0/48' },
    { facet: ['sw-core', '0.4.1'], ts: Date.now(), remote: 'srv-app01', remotePort: 'eth0' },
  ],
  localPorts: [
    { facet: ['sw-acc-02', '2'], port: 'Gi1/0/48' },
    { facet: ['sw-core', '2'], port: 'Gi1/0/1' },
    { facet: ['sw-core', '4'], port: 'Gi1/0/10' },
  ],
  ifaces: [
    { facet: ['sw-acc-02', 'Gi1/0/48'], speed: 1000 },
    { facet: ['sw-core', 'Gi1/0/10'], speed: 1000 },
  ],
});
assert.equal(lab.edges.length, 2, 'ida e volta do LLDP viram uma aresta');
assert.equal(lab.edges[0].label, 'Gi1/0/48 ↔ Gi1/0/2 · 1G');
assert.equal(lab.nodes.find(n => n.id === 'snmp:dev:srv-app01').kind, 'Servidor');
assert.equal(lab.nodes.find(n => n.id === 'snmp:dev:sw-core').attrs.Local, 'Lab Local - Rack 1');

// Uplink manual substitui o descoberto
const g = applyOverrides(mergeGraphs(k, s), { 'snmp:dev:imp-andar1': { uplink: 'snmp:dev:sw-andar2', port: 'Gi1/0/7', speed: 1000 } });
const up = g.edges.filter(e => e.target === 'snmp:dev:imp-andar1');
assert.equal(up.length, 1);
assert.equal(up[0].source, 'snmp:dev:sw-andar2');
assert.equal(up[0].label, 'Gi1/0/7 · 1G');

console.log('ok', JSON.stringify(summarize(g.nodes)));