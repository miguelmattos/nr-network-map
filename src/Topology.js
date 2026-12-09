// Desenho da topologia com Cytoscape.js + fCoSE (aceita caixas aninhadas: cluster > namespace > pod, site > aparelho).
import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import cytoscape from 'cytoscape';
import fcose from 'cytoscape-fcose';

if (!cytoscape.__fcose) {
  cytoscape.use(fcose);
  cytoscape.__fcose = true;
}

// Cores iguais às do mapa de casa (status e velocidade do link)
const C = {
  online: '#2f9e5b', idle: '#c98a12', offline: '#9aa7af', na: '#9aa7af',
  gig: '#2f7d4f', slow: '#c2410c', accent: '#0f6e7a', fg: '#17232b', muted: '#5b6b75',
  k8s: '#326ce5', onprem: '#6b5bb5',
};

const ICON = {
  cluster: '☸', namespace: '▢', node: '🖥', pod: '◉', service: '⇄', ingress: '⇥',
  site: '🏢', router: '⛁', switch: '⇋', firewall: '🛡', lb: '⚖', wifi: '📶', power: '🔋', printer: '🖨', server: '🖥', storage: '💾', device: '●',
};

// O NR One pode estar no tema claro ou escuro: decide pela cor de fundo da página.
export function isDarkTheme() {
  try {
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g);
    if (!m) return false;
    const [r, g, b] = m.map(Number);
    return 0.299 * r + 0.587 * g + 0.114 * b < 128;
  } catch (e) {
    return false;
  }
}

const makeStyle = dark => {
  const T = dark
    ? { bg: '#1c262c', fg: '#e3eaee', muted: '#93a4ae', edge: '#4a5a63', textBg: '#10181d', on: '#16352a', idle: '#3a2f14', off: '#232c31' }
    : { bg: '#ffffff', fg: C.fg, muted: C.muted, edge: '#c9d3d9', textBg: '#ffffff', on: '#e8f6ee', idle: '#fbf1dc', off: '#eef1f3' };
  return baseStyle(T);
};

const baseStyle = T => [
  { selector: 'node', style: {
    'background-color': T.bg, 'border-width': 2, 'border-color': ele => C[ele.data('status')] || C.na,
    label: 'data(label)', 'font-size': 11, 'font-family': 'Segoe UI, system-ui, sans-serif', color: T.fg,
    'text-valign': 'bottom', 'text-margin-y': 4, 'text-wrap': 'ellipsis', 'text-max-width': 120,
    width: 30, height: 30, shape: 'round-rectangle',
  } },
  { selector: 'node[icon]', style: { label: ele => `${ele.data('icon')} ${ele.data('label')}` } },
  { selector: 'node[status = "online"]', style: { 'background-color': T.on } },
  { selector: 'node[status = "idle"]', style: { 'background-color': T.idle } },
  { selector: 'node[status = "offline"]', style: { 'background-color': T.off, opacity: 0.7 } },
  { selector: 'node[status = "na"]', style: { 'border-style': 'dashed' } },
  { selector: 'node[cat = "pod"]', style: { shape: 'ellipse', width: 18, height: 18, 'font-size': 9 } },
  { selector: 'node[cat = "service"], node[cat = "ingress"]', style: { shape: 'diamond', width: 24, height: 24 } },
  { selector: 'node[cat = "router"], node[cat = "firewall"], node[cat = "switch"]', style: { width: 40, height: 30, 'font-weight': 600 } },
  { selector: 'node.sample', style: { 'border-style': 'dotted' } },
  { selector: ':parent', style: {
    'background-opacity': 0.04, 'border-width': 1.5, 'border-style': 'dashed', 'border-color': ele => (ele.data('group') === 'k8s' ? C.k8s : C.onprem),
    'text-valign': 'top', 'text-halign': 'center', 'text-margin-y': -4, 'font-size': 12, 'font-weight': 600, color: ele => (ele.data('group') === 'k8s' ? C.k8s : C.onprem),
    padding: 14, shape: 'round-rectangle',
  } },
  { selector: 'node:selected', style: { 'border-color': C.accent, 'border-width': 4 } },
  { selector: 'edge', style: { width: 1.5, 'line-color': T.edge, 'curve-style': 'bezier', 'target-arrow-shape': 'none', 'font-size': 9, color: T.muted, 'text-rotation': 'autorotate', 'text-background-color': T.textBg, 'text-background-opacity': 0.8, 'text-background-padding': 1 } },
  { selector: 'edge[kind = "link"]', style: { width: 3, 'line-color': C.gig, label: 'data(label)' } },
  { selector: 'edge[kind = "link"][speed < 1000]', style: { 'line-color': C.slow, 'line-style': 'dashed' } },
  { selector: 'edge[kind = "selects"]', style: { 'line-color': C.k8s, 'target-arrow-shape': 'triangle', 'target-arrow-color': C.k8s, 'arrow-scale': 0.7, width: 1.2 } },
  { selector: 'edge[kind = "routes"]', style: { 'line-color': C.accent, 'target-arrow-shape': 'triangle', 'target-arrow-color': C.accent, width: 2 } },
  { selector: 'edge[kind = "runs-on"]', style: { 'line-color': '#9aa7af', 'line-style': 'dotted', width: 1, opacity: 0.6 } },
  { selector: '.faded', style: { opacity: 0.15 } },
];

function toElements(graph, showRunsOn) {
  const nodeIds = new Set(graph.nodes.map(n => n.id));
  const nodes = graph.nodes.map(n => ({
    data: {
      id: n.id, label: n.isGroup ? `${n.name} (${n.kind})` : n.name, parent: n.parent && nodeIds.has(n.parent) ? n.parent : undefined,
      status: n.status, cat: n.cat, group: n.group, icon: ICON[n.cat],
    },
    classes: n.sample ? 'sample' : '',
  }));
  const edges = graph.edges
    .filter(e => nodeIds.has(e.source) && nodeIds.has(e.target) && (showRunsOn || e.kind !== 'runs-on'))
    .map(e => ({ data: { id: e.id, source: e.source, target: e.target, kind: e.kind, label: e.label || '', speed: e.speed || 0 } }));
  return [...nodes, ...edges];
}

export default function Topology({ graph, selected, onSelect, showRunsOn, layoutKey }) {
  const box = useRef(null);
  const cy = useRef(null);
  const lastLayout = useRef(null);

  useEffect(() => {
    cy.current = cytoscape({ container: box.current, style: makeStyle(isDarkTheme()), wheelSensitivity: 0.2, minZoom: 0.1, maxZoom: 3 });
    return () => cy.current && cy.current.destroy();
  }, []);

  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    const handler = evt => onSelect(evt.target === c ? null : evt.target.id());
    c.on('tap', handler);
    return () => c.off('tap', handler);
  }, [onSelect]);

  // Recarrega os elementos; mantém posições de quem já existia, refaz o layout quando muda a estrutura
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    const els = toElements(graph, showRunsOn);
    const before = new Set(c.elements().map(e => e.id()));
    const after = new Set(els.map(e => e.data.id));
    const changed = lastLayout.current !== layoutKey || before.size !== after.size || [...after].some(id => !before.has(id));
    lastLayout.current = layoutKey;
    c.batch(() => {
      c.elements().filter(e => !after.has(e.id())).remove();
      els.forEach(el => {
        const cur = c.getElementById(el.data.id);
        if (cur.nonempty()) {
          cur.data(el.data);
          cur.classes(el.classes || '');
        } else {
          c.add(el);
        }
      });
    });
    if (changed) {
      c.layout({
        name: 'fcose', quality: 'default', animate: false, randomize: true, nodeRepulsion: () => 9000,
        idealEdgeLength: e => (e.data('kind') === 'link' ? 90 : 60), nestingFactor: 0.6, gravity: 0.3, packComponents: true, tile: true,
      }).run();
    }
  }, [graph, showRunsOn, layoutKey]);

  // Destaca o selecionado e seus vizinhos
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    c.batch(() => {
      c.elements().removeClass('faded').unselect();
      if (!selected) return;
      const n = c.getElementById(selected);
      if (n.empty()) return;
      n.select();
      if (!n.isParent()) {
        const keep = n.closedNeighborhood().union(n.ancestors()).union(n.closedNeighborhood().nodes().ancestors());
        c.elements().not(keep).addClass('faded');
      }
    });
  }, [selected, graph]);

  return <div ref={box} className="topology" role="img" aria-label="Topologia da rede" />;
}

Topology.propTypes = {
  graph: PropTypes.object.isRequired,
  selected: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  showRunsOn: PropTypes.bool,
  layoutKey: PropTypes.number,
};
