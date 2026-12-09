# nr-network-map

Mapa de rede com **auto-discovery** para redes corporativas, rodando como **Nerdpack** (app) no **New Relic One**.
Junta num só mapa interativo:

- **Kubernetes**: clusters, nós, namespaces, pods, services e ingress, com as ligações service → pod (selector × labels), ingress → service e pod → nó.
- **On-prem**: roteadores, switches, firewalls, servidores, APs, nobreaks e impressoras descobertos por **SNMP**, com as ligações físicas (LLDP) e a velocidade de cada link.

A ideia vem de um mapa de rede doméstico: árvore física (roteador > switch > porta > aparelho), status online / visto há pouco / offline, notas por aparelho e um inventário editável que completa o que a descoberta não sabe.

## Arquitetura

```
 Kubernetes (API do cluster + kubelet)          Equipamentos on-prem (SNMP v2c/v3, LLDP)
            │                                                │
   nri-kubernetes (Helm, newrelic-bundle)        ktranslate (container Docker/K8s, NPM)
            │  K8sNodeSample, K8sPodSample,                  │  Metric (instrumentation.provider='kentik'),
            │  K8sServiceSample, K8sNamespaceSample          │  device_name, src_addr, provider, if_*, lldp*
            └──────────────────────┬─────────────────────────┘
                                   ▼
                          NRDB (conta New Relic)
                                   │  NerdGraph: actor.account.nrql (uma ida por fonte)
                                   ▼
          Nerdpack nr-network-map (React, roda no navegador dentro do NR One)
            src/sources.js        consulta o NerdGraph; fonte sem dados cai no exemplo
            src/discovery/*.js    linhas NRQL → grafo comum (puro, testável sem nr1)
            src/model.js          modelo de nós/arestas, status, inventário manual
            src/Topology.js       Cytoscape.js + fCoSE (caixas aninhadas)
            NerdStorage (conta)   inventário manual: nome, nota, uplink, porta, velocidade
```

**Por que assim:** um Nerdpack roda no navegador e não fala SNMP nem chama a API do cluster diretamente.
A coleta fica com os agentes oficiais da New Relic (`nri-kubernetes` lê a API do Kubernetes; `ktranslate` faz o polling SNMP),
e o app só lê o NRDB pelo NerdGraph. Assim o app herda autenticação, permissões por conta e retenção do New Relic.

### Modelo de dados

| Campo | Significado | Equivalente no mapa doméstico |
|---|---|---|
| `id` | `k8s:pod:<cluster>:<ns>:<pod>`, `snmp:dev:<device_name>`… | `id` |
| `name`, `kind`, `cat` | nome, tipo legível, categoria (ícone/estilo) | `name`, `kind`, `cat` |
| `group` | `k8s` ou `onprem` | `group` |
| `parent` | caixa que contém o nó (cluster > namespace, site) | (grupos do mapa) |
| `uplink`, `port`, `speed` | ligação física: em quem está ligado, porta, Mbps | `parent`, `port`, `speed` |
| `status` | `online` / `idle` (visto há pouco) / `offline` / `na` | igual |
| `note` | nota livre | `note` |

Status: visto há menos de 3 min = online; até 15 min = visto há pouco; mais que isso = offline.
Pods `Pending` contam como "visto há pouco", `Failed`/`Unknown` como offline.

As edições do inventário ficam no **NerdStorage da conta** (coleção `nr-network-map`, documento `overrides`)
e têm prioridade sobre a descoberta. Um uplink manual substitui a ligação descoberta por LLDP.

## Rodar localmente

Pré-requisitos: Node.js LTS, [nr1 CLI](https://one.newrelic.com/developer-center) e um perfil com a sua User API key:

```powershell
nr1 profiles:add --name <perfil> --api-key <NRAK-...> --region us
npm install
nr1 nerdpack:serve
```

Abra o launcher direto:
https://one.newrelic.com/launcher/c267afbb-a18a-4688-a9cf-c2afabab19a9.network-map-launcher?nerdpacks=local
e escolha a conta no seletor do topo do mapa.
Sem dados reais na conta escolhida, cada fonte mostra dados de **exemplo** (borda pontilhada e selo "exemplo").

Dicas (aprendidas na primeira execução):
- O UUID do Nerdpack precisa ser gerado pelo `nr1` (`nr1 nerdpack:uuid -g`), não à mão.
- O id do launcher (`network-map-launcher`) tem de ser diferente do id do nerdlet (`network-map`); com o mesmo id o build junta os dois e o nerdlet fica sem JS.
- O servidor local responde em `https://<sid>.nr-local.net:9973` (certificado Let's Encrypt válido), não em `localhost`. Use um navegador comum (Chrome/Edge) logado com o mesmo usuário da API key do perfil; navegadores embutidos que bloqueiam acesso a endereços locais não carregam o Nerdpack.
- `npm test` roda o teste da descoberta com os dados de exemplo, sem precisar do nr1.

## Coletores (para ter dados reais)

- **Kubernetes:** instale o bundle oficial (`helm install newrelic-bundle newrelic/nri-bundle ...`) pelo guided install do New Relic.
  O app usa `K8sNodeSample`, `K8sPodSample` (inclui `label.*`), `K8sServiceSample` (inclui `selector.*`) e `K8sNamespaceSample`.
- **SNMP on-prem:** rode o `ktranslate` (guided install "Network monitoring" → SNMP) com um `snmp-base.yaml` listando
  as faixas de IP para discovery (`discovery.cidrs`) e as credenciais SNMP (de preferência v3, guardadas fora do repositório).
  Habilite a coleta LLDP no perfil para ganhar as ligações físicas.

## Próximas etapas

1. **Validar com dados reais** de um cluster e de um ktranslate, e ajustar os nomes de atributo das consultas
   (principalmente LLDP: `lldpRemSysName`, `lldpRemPortId`, que dependem do perfil SNMP).
2. **Ingress real:** a integração padrão não coleta Ingress. Opções: entidades `K8S_INGRESS`/eventos do kube-state-metrics
   via Prometheus (`kube_ingress_info`, `kube_ingress_path`) ou um pequeno coletor que lê a API e grava `K8sIngressSample` customizado.
3. **Relacionamentos do NerdGraph:** usar `entitySearch` + `relatedEntities` para status de alerta (`alertSeverity`),
   link para a entidade no NR One e ligações que a plataforma já sintetiza (ex.: APM → pod, host → switch).
4. **Fluxos (NetFlow/sFlow via ktranslate):** espessura das arestas por tráfego e top talkers no painel.
5. **Interfaces:** utilização, erros e descartes por porta (`kentik.snmp.ifHCInOctets` etc.), alerta de link abaixo do esperado
   (como o "100M" do mapa doméstico).
6. **Escala:** paginar consultas acima de 5000 linhas (`LIMIT MAX`), agrupar pods por Deployment/ReplicaSet, recolher namespaces,
   salvar posições arrastadas no NerdStorage do usuário.
7. **Multi-conta:** juntar várias contas no mesmo mapa (`accountIds`), com um site/cluster por conta.
8. **Publicar:** `nr1 nerdpack:publish` + `nr1 nerdpack:subscribe` para a conta corporativa, e CI no GitHub (lint + build).

## Estrutura

```
nerdlets/network-map/   entrada do nerdlet (index.js, nr1.json, styles.scss)
launchers/network-map-launcher/  launcher em Apps
scripts/test-discovery.mjs       teste da descoberta (npm test)
src/                    código do mapa (ver Arquitetura)
```
