// Tela principal: controles, resumo, legenda, topologia, painel do item e tabela de tudo que foi descoberto.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { AccountPicker } from 'nr1';
import Topology, { isDarkTheme } from './Topology';
import DetailPanel from './DetailPanel';
import { discoverAll, saveOverride } from './sources';
import { applyOverrides, STATUS, summarize } from './model';

const REFRESH_MS = 60 * 1000;
const GROUPS = { k8s: 'Kubernetes', onprem: 'On-prem (SNMP)' };

export default function NetworkMap({ accountId, onAccountChange }) {
  const [mode, setMode] = useState('auto'); // 'auto' = dados reais (com exemplo onde faltar) | 'mock'
  const [result, setResult] = useState(null);
  const [overrides, setOverrides] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [auto, setAuto] = useState(true);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState({ k8s: true, onprem: true, text: '' });
  const [showRunsOn, setShowRunsOn] = useState(false);
  const [layoutKey, setLayoutKey] = useState(0);
  const busyRef = useRef(false);
  const [dark] = useState(isDarkTheme);

  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await discoverAll(accountId, mode);
      setResult(r);
      setOverrides(r.overrides);
      setError(null);
    } catch (e) {
      setError(`A descoberta falhou: ${e.message}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [accountId, mode]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!auto) return undefined;
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [auto, refresh]);

  // Reaplica as edições do inventário sem nova descoberta
  const graph = useMemo(() => {
    if (!result) return { nodes: [], edges: [] };
    return applyOverrides(result.graph, overrides);
  }, [result, overrides]);

  const visible = useMemo(() => {
    const q = filter.text.trim().toLowerCase();
    const byGroup = graph.nodes.filter(n => filter[n.group]);
    if (!q) return { nodes: byGroup, edges: graph.edges };
    const hit = new Set(byGroup.filter(n => `${n.name} ${n.ip || ''} ${n.kind}`.toLowerCase().includes(q)).map(n => n.id));
    // mantém as caixas que contêm algum resultado
    const keep = new Set(hit);
    const byId = new Map(byGroup.map(n => [n.id, n]));
    hit.forEach(id => { let p = byId.get(id).parent; while (p && !keep.has(p)) { keep.add(p); p = byId.get(p) && byId.get(p).parent; } });
    return { nodes: byGroup.filter(n => keep.has(n.id)), edges: graph.edges };
  }, [graph, filter]);

  const sum = summarize(visible.nodes);
  const sel = selected && graph.nodes.find(n => n.id === selected);

  const onSave = async (id, form) => {
    const node = graph.nodes.find(n => n.id === id);
    const patch = { ...form, name: form.name && form.name !== node.name ? form.name : '' };
    const next = await saveOverride(accountId, overrides, id, patch);
    setOverrides(next);
  };

  const rows = visible.nodes.filter(n => !n.isGroup).sort((a, b) => (a.group + a.kind + a.name).localeCompare(b.group + b.kind + b.name));
  const parentName = id => { const p = graph.nodes.find(n => n.id === id); return p ? p.name : ''; };

  return (
    <div className={`netmap${dark ? ' dark' : ''}`}>
      <header>
        <div>
          <h1>Mapa da Rede</h1>
          <div className="meta">
            {result ? `Última descoberta ${result.scannedAt.toLocaleString('pt-BR')}` : 'Descobrindo…'}
            {result && result.sources.map(s => (
              <span key={s.label} className={`src ${s.mode}`} title={s.reason || s.warning || ''}>
                {s.label}: {s.mode === 'real' ? 'dados reais' : `exemplo (${s.reason})`}
              </span>
            ))}
          </div>
        </div>
        <div className="controls">
          <AccountPicker value={accountId} onChange={(e, v) => onAccountChange(v)} />
          <select value={mode} onChange={e => setMode(e.target.value)} aria-label="Fonte dos dados">
            <option value="auto">Dados reais (exemplo onde faltar)</option>
            <option value="mock">Só demonstração</option>
          </select>
          <button className="primary" type="button" onClick={refresh} disabled={busy}>{busy ? '⟳ Descobrindo…' : 'Atualizar agora'}</button>
          <button className="toggle" type="button" aria-pressed={auto} onClick={() => setAuto(!auto)}>
            <span className="dot" />Atualização a cada 1 min: {auto ? 'ligada' : 'desligada'}
          </button>
          <button type="button" onClick={() => setLayoutKey(k => k + 1)}>Reorganizar</button>
        </div>
      </header>

      {error && <div className="err">{error}</div>}

      <div className="bar">
        <div className="summary">
          <span><b>{sum.online}</b> online</span>
          <span><b>{sum.idle}</b> vistos há pouco</span>
          <span><b>{sum.offline}</b> offline</span>
          <span><b>{sum.total}</b> itens</span>
        </div>
        <div className="filters">
          {Object.entries(GROUPS).map(([g, label]) => (
            <label key={g}><input type="checkbox" checked={filter[g]} onChange={e => setFilter({ ...filter, [g]: e.target.checked })} /> {label}</label>
          ))}
          <label><input type="checkbox" checked={showRunsOn} onChange={e => setShowRunsOn(e.target.checked)} /> Pod → nó</label>
          <input type="search" placeholder="Buscar nome, IP ou tipo" value={filter.text} onChange={e => setFilter({ ...filter, text: e.target.value })} />
        </div>
      </div>

      <div className="legend">
        <span><i className="ln" style={{ borderColor: '#2f7d4f' }} />Link ≥ 1 Gbps</span>
        <span><i className="ln dashed" style={{ borderColor: '#c2410c' }} />Link &lt; 1 Gbps</span>
        <span><i className="ln" style={{ borderColor: '#326ce5' }} />Service → pod</span>
        <span><i className="ln" style={{ borderColor: '#0f6e7a' }} />Ingress → service</span>
        <span><i className="sd" style={{ background: '#2f9e5b' }} />Online</span>
        <span><i className="sd" style={{ background: '#c98a12' }} />Visto há pouco / Pending</span>
        <span><i className="sd" style={{ background: '#9aa7af' }} />Offline / Failed</span>
        <span><i className="sd dotted" />Borda pontilhada = dado de exemplo</span>
      </div>

      <div className="main">
        <div className="diagram">
          <Topology graph={visible} selected={selected} onSelect={setSelected} showRunsOn={showRunsOn} layoutKey={layoutKey} />
        </div>
        {sel && (
          <DetailPanel node={sel} nodes={graph.nodes} canEdit={!!accountId} onSave={onSave} onClose={() => setSelected(null)} />
        )}
      </div>

      <section>
        <h2>Tudo que foi descoberto ({rows.length})</h2>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Status</th><th>Nome</th><th>Tipo</th><th>IP</th><th>Onde</th><th>Fonte</th></tr></thead>
            <tbody>
              {rows.map(n => (
                <tr key={n.id} className={`row${selected === n.id ? ' sel' : ''}`} onClick={() => setSelected(n.id)}>
                  <td><span className={`pill p-${n.status}`}>{STATUS[n.status]}</span></td>
                  <td>{n.name}{n.sample ? <span className="pill p-sample">exemplo</span> : null}</td>
                  <td>{n.kind}</td>
                  <td className="n">{n.ip || '—'}</td>
                  <td>{[parentName(n.parent), n.port].filter(Boolean).join(' · ') || '—'}</td>
                  <td>{n.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

NetworkMap.propTypes = {
  accountId: PropTypes.number,
  onAccountChange: PropTypes.func.isRequired,
};
