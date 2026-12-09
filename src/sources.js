// Busca os dados no NRDB pelo NerdGraph (uma ida ao servidor por fonte) e monta o grafo.
// Fonte sem dados (ou com erro) cai nos dados de demonstração, marcados como "exemplo".
import { NerdGraphQuery, AccountStorageQuery, AccountStorageMutation } from 'nr1';
import { K8S_QUERIES, buildK8sGraph } from './discovery/k8s';
import { SNMP_QUERIES, buildSnmpGraph } from './discovery/snmp';
import { mockK8s, mockSnmp } from './discovery/mock';
import { mergeGraphs } from './model';

const STORE = { collection: 'nr-network-map', documentId: 'overrides' };

async function runNrql(accountId, queries) {
  const names = Object.keys(queries);
  const vars = names.map(n => `$${n}: Nrql!`).join(', ');
  const fields = names.map(n => `${n}: nrql(query: $${n}, timeout: 90) { results }`).join('\n');
  const query = `query($accountId: Int!, ${vars}) { actor { account(id: $accountId) { ${fields} } } }`;
  const { data, errors, error } = await NerdGraphQuery.query({
    query,
    variables: { accountId, ...queries },
    fetchPolicyType: NerdGraphQuery.FETCH_POLICY_TYPE.NO_CACHE,
  });
  const err = error || (errors && errors.length ? errors[0] : null);
  const acc = data && data.actor && data.actor.account;
  if (!acc) throw new Error(err ? err.message || String(err) : 'Sem resposta do NerdGraph');
  const out = {};
  names.forEach(n => { out[n] = (acc[n] && acc[n].results) || []; });
  return { rows: out, warning: err ? err.message || String(err) : null };
}

async function discover(label, accountId, queries, build, mock, mode, hasData) {
  if (mode === 'mock' || !accountId) {
    return { graph: build(mock(), { sample: true }), info: { label, mode: 'exemplo', reason: accountId ? 'modo demonstração' : 'nenhuma conta selecionada' } };
  }
  try {
    const { rows, warning } = await runNrql(accountId, queries);
    if (!hasData(rows)) {
      return { graph: build(mock(), { sample: true }), info: { label, mode: 'exemplo', reason: 'nenhum dado nesta conta nos últimos 30 min' } };
    }
    return { graph: build(rows), info: { label, mode: 'real', warning } };
  } catch (e) {
    return { graph: build(mock(), { sample: true }), info: { label, mode: 'exemplo', reason: `erro na consulta: ${e.message}` } };
  }
}

export async function loadOverrides(accountId) {
  if (!accountId) return {};
  try {
    const { data } = await AccountStorageQuery.query({ accountId, ...STORE });
    return data || {};
  } catch (e) {
    return {};
  }
}

export async function saveOverride(accountId, all, id, patch) {
  const next = { ...all, [id]: { ...(all[id] || {}), ...patch } };
  Object.keys(next[id]).forEach(k => { if (next[id][k] === '' || next[id][k] == null) delete next[id][k]; });
  if (!Object.keys(next[id]).length) delete next[id];
  await AccountStorageMutation.mutate({
    accountId,
    actionType: AccountStorageMutation.ACTION_TYPE.WRITE_DOCUMENT,
    ...STORE,
    document: next,
  });
  return next;
}

export async function discoverAll(accountId, mode) {
  const [k8s, snmp, overrides] = await Promise.all([
    discover('Kubernetes', accountId, K8S_QUERIES, buildK8sGraph, mockK8s, mode, r => r.pods.length + r.nodes.length > 0),
    discover('SNMP on-prem', accountId, SNMP_QUERIES, buildSnmpGraph, mockSnmp, mode, r => r.devices.length > 0),
    loadOverrides(accountId),
  ]);
  // Grafo "cru" (sem o inventário manual): a tela aplica as edições por cima, assim desfazer uma edição funciona.
  const graph = mergeGraphs(k8s.graph, snmp.graph);
  return { graph, overrides, sources: [k8s.info, snmp.info], scannedAt: new Date() };
}
