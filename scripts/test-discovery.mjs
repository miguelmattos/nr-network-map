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

// Uplink manual substitui o descoberto
const g = applyOverrides(mergeGraphs(k, s), { 'snmp:dev:imp-andar1': { uplink: 'snmp:dev:sw-andar2', port: 'Gi1/0/7', speed: 1000 } });
const up = g.edges.filter(e => e.target === 'snmp:dev:imp-andar1');
assert.equal(up.length, 1);
assert.equal(up[0].source, 'snmp:dev:sw-andar2');
assert.equal(up[0].label, 'Gi1/0/7 · 1G');

console.log('ok', JSON.stringify(summarize(g.nodes)));