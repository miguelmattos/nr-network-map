// Painel do item selecionado: dados descobertos + inventário manual (nome, nota, uplink/porta/velocidade).
import React, { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { STATUS, fmtSpeed } from './model';

export default function DetailPanel({ node, nodes, canEdit, onSave, onClose }) {
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    setForm({ name: '', note: node.note || '', uplink: node.uplink || '', port: node.port || '', speed: node.speed || '' });
    setMsg(null);
  }, [node.id]);

  const set = k => e => setForm({ ...form, [k]: e.target.value });
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await onSave(node.id, form);
      setMsg('Salvo no inventário (NerdStorage da conta).');
    } catch (e) {
      setMsg(`Não consegui salvar: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };
  const candidates = nodes.filter(n => !n.isGroup && n.id !== node.id && n.group === node.group);
  const attrs = Object.entries(node.attrs || {}).filter(([, v]) => v != null && v !== '');

  return (
    <aside className="panel" aria-label={`Detalhes de ${node.name}`}>
      <button className="x" type="button" aria-label="Fechar" onClick={onClose}>×</button>
      <h2>{node.name}</h2>
      <div>
        <span className={`pill p-${node.status}`}>{STATUS[node.status] || node.status}</span>{' '}
        {node.sample && <span className="pill p-sample">exemplo</span>}
      </div>
      <dl>
        <dt>Tipo</dt><dd>{node.kind}</dd>
        <dt>Fonte</dt><dd>{node.source}</dd>
        {node.ip && (<><dt>IP</dt><dd>{node.ip}</dd></>)}
        {node.port && (<><dt>Porta</dt><dd>{node.port}{node.speed ? ` · ${fmtSpeed(Number(node.speed))}` : ''}</dd></>)}
        {node.isGroup && (<><dt>Itens</dt><dd>{node.childCount || 0}</dd></>)}
        {attrs.map(([k, v]) => (<React.Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></React.Fragment>))}
        <dt>ID</dt><dd className="mono">{node.id}</dd>
      </dl>
      {node.note && <p className="note">{node.note}</p>}

      {canEdit && !node.isGroup && (
        <details className="edit">
          <summary>Editar inventário</summary>
          <label>Nome exibido<input value={form.name} placeholder={node.name} onChange={set('name')} /></label>
          <label>Nota<textarea rows={3} value={form.note} onChange={set('note')} /></label>
          <label>Uplink (ligado em)
            <select value={form.uplink} onChange={set('uplink')}>
              <option value="">— descoberto automaticamente —</option>
              {candidates.map(n => <option key={n.id} value={n.id}>{n.name} ({n.kind})</option>)}
            </select>
          </label>
          <div className="row2">
            <label>Porta<input value={form.port} placeholder="Gi1/0/12" onChange={set('port')} /></label>
            <label>Velocidade (Mbps)<input type="number" min="0" value={form.speed} onChange={set('speed')} /></label>
          </div>
          <button className="primary" type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</button>
          {msg && <p className="hint">{msg}</p>}
        </details>
      )}
    </aside>
  );
}

DetailPanel.propTypes = {
  node: PropTypes.object.isRequired,
  nodes: PropTypes.array.isRequired,
  canEdit: PropTypes.bool,
  onSave: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
