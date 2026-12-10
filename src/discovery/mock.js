// Dados de demonstração no mesmo formato das linhas que as consultas NRQL devolvem.
// Assim os builders (k8s.js / snmp.js) são exercitados exatamente como com dados reais.
// Rede fictícia: nada aqui vem de uma rede real.

const ago = (now, min) => now - min * 60 * 1000;

export function mockK8s(now = Date.now()) {
  const c = 'demo-prod-sp';
  const nodes = ['node-a', 'node-b', 'node-c'].map((n, i) => ({
    facet: [c, n], ts: ago(now, i === 2 ? 6 : 0.5), ready: 1, cpu: 8, mem: 32 * 2 ** 30,
  }));
  const pod = (ns, name, node, app, status = 'Running', ip, min = 0.5, extra = {}) => ({
    row: { facet: [c, ns, name], ts: ago(now, min), status, ip, node, ownerKind: 'ReplicaSet', owner: `${app}-7d9f` },
    labels: { timestamp: ago(now, min), clusterName: c, namespaceName: ns, podName: name, 'label.app': app, ...extra },
  });
  const pods = [
    pod('loja', 'web-7d9f-x1', 'node-a', 'web', 'Running', '10.42.0.11'),
    pod('loja', 'web-7d9f-x2', 'node-b', 'web', 'Running', '10.42.1.12'),
    pod('loja', 'carrinho-5c-k2', 'node-b', 'carrinho', 'Running', '10.42.1.20'),
    pod('loja', 'pagamento-6b-z9', 'node-c', 'pagamento', 'Pending', undefined, 6),
    pod('dados', 'postgres-0', 'node-c', 'postgres', 'Running', '10.42.2.5'),
    pod('dados', 'redis-0', 'node-a', 'redis', 'Running', '10.42.0.30'),
    pod('kube-system', 'coredns-55-a', 'node-a', 'kube-dns', 'Running', '10.42.0.2', 0.5, { 'label.k8s-app': 'kube-dns' }),
    pod('kube-system', 'ingress-nginx-ctl-1', 'node-b', 'ingress-nginx', 'Running', '10.42.1.3'),
    pod('batch', 'relatorio-28511-q', 'node-c', 'relatorio', 'Failed', undefined, 20),
  ];
  const svc = (ns, name, app, ip, type = 'ClusterIP', lb) => ({
    timestamp: ago(now, 1), clusterName: c, namespaceName: ns, serviceName: name, clusterIP: ip, specType: type, loadBalancerIP: lb, 'selector.app': app,
  });
  return {
    nodes,
    namespaces: ['loja', 'dados', 'kube-system', 'batch'].map(ns => ({ facet: [c, ns], ts: ago(now, 1), status: 'Active' })),
    pods: pods.map(p => p.row),
    podLabels: pods.map(p => p.labels),
    services: [
      svc('loja', 'web', 'web', '10.43.0.10'),
      svc('loja', 'carrinho', 'carrinho', '10.43.0.11'),
      svc('loja', 'pagamento', 'pagamento', '10.43.0.12'),
      svc('dados', 'postgres', 'postgres', '10.43.1.5'),
      svc('dados', 'redis', 'redis', '10.43.1.6'),
      svc('kube-system', 'ingress-nginx', 'ingress-nginx', '10.43.9.1', 'LoadBalancer', '172.16.20.50'),
    ],
    ingresses: [
      { timestamp: ago(now, 1), clusterName: c, namespaceName: 'loja', ingressName: 'loja-ingress', host: 'loja.exemplo.corp', backends: ['web', 'carrinho', 'pagamento'] },
    ],
  };
}

export function mockSnmp(now = Date.now()) {
  const dev = (name, provider, ip, site, min = 0.5, sysDescr) => ({ facet: [name], ts: ago(now, min), ip, provider, site, sysDescr });
  // Mesmo formato do ktranslate: vizinho por Index "0.<porta>.1", nome da porta local e velocidade em consultas à parte.
  const localPorts = [];
  const ifaces = [];
  const nPorts = {};
  const nb = (a, b, localPort, remotePort, speed) => {
    const num = (nPorts[a] = (nPorts[a] || 0) + 1);
    localPorts.push({ facet: [a, String(num)], port: localPort });
    ifaces.push({ facet: [a, localPort], speed });
    return { facet: [a, `0.${num}.1`], ts: ago(now, 1), remote: b, remotePort };
  };
  return {
    localPorts,
    ifaces,
    devices: [
      dev('fw-borda-01', 'kentik-firewall', '172.16.0.1', 'Matriz SP'),
      dev('rt-core-01', 'kentik-router', '172.16.0.2', 'Matriz SP'),
      dev('sw-core-01', 'kentik-switch', '172.16.0.10', 'Matriz SP'),
      dev('sw-andar1', 'kentik-switch', '172.16.1.2', 'Matriz SP'),
      dev('sw-andar2', 'kentik-switch', '172.16.2.2', 'Matriz SP', 8),
      dev('sw-datacenter', 'kentik-switch', '172.16.20.2', 'Matriz SP'),
      dev('wlc-01', 'kentik-wireless', '172.16.0.20', 'Matriz SP'),
      dev('srv-esxi-01', 'kentik-host', '172.16.20.11', 'Matriz SP'),
      dev('srv-esxi-02', 'kentik-host', '172.16.20.12', 'Matriz SP'),
      dev('nas-backup', 'kentik-nas', '172.16.20.30', 'Matriz SP'),
      dev('ups-dc-01', 'kentik-ups', '172.16.20.40', 'Matriz SP', 40),
      dev('imp-andar1', 'kentik-printer', '172.16.1.50', 'Matriz SP'),
      dev('rt-filial-rj', 'kentik-router', '172.17.0.1', 'Filial RJ'),
      dev('sw-filial-rj', 'kentik-switch', '172.17.0.2', 'Filial RJ'),
    ],
    neighbors: [
      nb('fw-borda-01', 'rt-core-01', 'port2', 'Gi0/0', 10000),
      nb('rt-core-01', 'sw-core-01', 'Te0/1', 'Te1/0/1', 10000),
      nb('sw-core-01', 'sw-andar1', 'Te1/0/2', 'Gi1/0/49', 1000),
      nb('sw-core-01', 'sw-andar2', 'Te1/0/3', 'Gi1/0/49', 1000),
      nb('sw-core-01', 'sw-datacenter', 'Te1/0/4', 'Te1/0/1', 10000),
      nb('sw-core-01', 'wlc-01', 'Gi1/0/10', 'port1', 1000),
      nb('sw-datacenter', 'srv-esxi-01', 'Te1/0/11', 'vmnic0', 10000),
      nb('sw-datacenter', 'srv-esxi-02', 'Te1/0/12', 'vmnic0', 10000),
      nb('sw-datacenter', 'nas-backup', 'Gi1/0/30', 'eth0', 1000),
      nb('sw-datacenter', 'ups-dc-01', 'Gi1/0/40', 'nmc', 100),
      nb('sw-andar1', 'imp-andar1', 'Gi1/0/12', 'eth0', 100),
      nb('rt-core-01', 'rt-filial-rj', 'Tu100', 'Tu100', 200),
      nb('rt-filial-rj', 'sw-filial-rj', 'Gi0/1', 'Gi1/0/1', 1000),
    ],
  };
}
