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
  O nrk8s **não coleta Ingress**: para a ligação ingress → service, ligue o `newrelic-prometheus-agent` do bundle com um job que lê
  só `kube_ingress_info|kube_ingress_path` do kube-state-metrics e `lowDataMode: false` nesse agente (o modo econômico dele descarta
  tudo que começa com `kube_`). Exemplo pronto em [`lab/k8s/nri-values.yaml`](lab/k8s/nri-values.yaml); o app lê
  `kube_ingress_path` (`cluster_name`, `namespace`, `ingress`, `host`, `path`, `service_name`).
- **SNMP on-prem:** rode o `ktranslate` (guided install "Network monitoring" → SNMP) com um `snmp-base.yaml` listando
  as faixas de IP para discovery (`discovery.cidrs`) e as credenciais SNMP (de preferência v3, guardadas fora do repositório).
  Para ganhar as ligações físicas, estenda o perfil dos aparelhos com a coleta LLDP no formato de `lab/snmp/profiles/lab-lldp.yml`
  (ver "O que o lab ensinou").

## Laboratório local

Para ter **dados reais** sem um cluster nem uma rede de verdade, a pasta [`lab/`](lab) monta tudo numa máquina Windows 11
(testado com PowerShell 5.1, 16 vCPU / 24 GB):

| Peça | Como | O que gera no NRDB |
|---|---|---|
| WSL2 + Ubuntu 24.04 | `wsl --install`; Docker Engine, kind, kubectl e helm instalados dentro do Ubuntu por `lab/wsl/bootstrap.sh` (fontes oficiais, com checksum) | |
| Cluster **kind `lab-local`** (1 control-plane + 1 worker) | `lab/k8s/kind-config.yaml` | `K8sNodeSample` |
| Traefik + loja de exemplo | namespace `loja`: deployments `web` (2), `api` (2), `cache` (1) com `app=`, um Service cada e o Ingress `loja-ingress` (`/` → web, `/api` → api) | `K8sPodSample`, `K8sServiceSample`, `K8sNamespaceSample` |
| `newrelic/nri-bundle` | `lab/k8s/nri-values.yaml` (`lowDataMode`, cluster `lab-local`, chave via Secret; agente Prometheus só para Ingress) | os `K8s*Sample` acima e `Metric` `kube_ingress_path` |
| 6 agentes **snmpsim** | `lab/snmp/topology.json` → `.snmprec` (system, IF-MIB com contadores crescentes, LLDP-MIB nos dois lados de cada link): `fw-edge`, `rtr-core`, `sw-core`, `sw-acc-01`, `sw-acc-02`, `srv-app01` em 172.30.0.11–16 | |
| **ktranslate** (`kentik/ktranslate:v2`) | `lab/snmp/compose.yaml`; discovery em 172.30.0.0/27 grava os aparelhos no `snmp-base.yaml` local; perfis do lab em `lab/snmp/profiles/` (os perfis Cisco/Fortinet oficiais não coletam LLDP) | `Metric` com `instrumentation.provider='kentik'` |

O ingress-nginx foi aposentado pelo projeto Kubernetes em 2026; por isso o lab usa Traefik.

### Subir

Uma vez só (precisa de administrador e de **um reinício** do Windows para o Virtual Machine Platform):

```powershell
winget install --id Microsoft.WSL --source winget
wsl --install --no-distribution
```

Depois do reinício:

```powershell
wsl --install Ubuntu-24.04 --no-launch
```

```powershell
wsl -d Ubuntu-24.04 -u root -- bash lab/wsl/bootstrap.sh
```

```powershell
wsl -d Ubuntu-24.04 -u root -- bash lab/wsl/set-license.sh
```

O `set-license.sh` pede a **INGEST - LICENSE** key (40 caracteres, termina em `NRAL`; uma User key `NRAK-` é recusada com 403)
e guarda tudo **fora do repositório**, em `/root/.nr-lab/env` dentro do WSL (modo 600):
`NEW_RELIC_LICENSE_KEY`, `NR_ACCOUNT_ID` (3557094), `NR_CLUSTER_NAME` (`lab-local`) e `SNMP_COMMUNITY` (aleatória, só do lab).
Ficam ali também os `.snmprec` gerados e o `snmp-base.yaml` preenchido pelo discovery.

Daí em diante, para subir (ou religar depois de reiniciar o PC):

```powershell
.\lab\up.ps1
```

`.\lab\up.ps1 k8s` ou `.\lab\up.ps1 snmp` sobem só uma parte. O script deixa um `sleep infinity` oculto no WSL para a VM não desligar sozinha.
Em uns 2 minutos os dados aparecem:

```sql
FROM Metric SELECT uniques(device_name) WHERE instrumentation.provider = 'kentik' SINCE 30 minutes ago
FROM K8sPodSample SELECT uniqueCount(podName) WHERE clusterName = 'lab-local' SINCE 10 minutes ago FACET namespaceName
```

### Derrubar

```powershell
.\lab\down.ps1
```

Apaga o cluster kind e os containers SNMP e encerra o Ubuntu. Os arquivos locais em `/root/.nr-lab` ficam;
`.\lab\down.ps1 -Purge` apaga também esses. Para liberar toda a memória da VM: `wsl --shutdown`.

### Custo de recursos

Medido em dez/2026:

- **Máquina:** com tudo rodando, o WSL usa cerca de 2,2 GB de RAM (o limite padrão é metade da RAM do PC) e quase nada de CPU parado.
  São 2 nós kind (~1,4 GB), 22 pods, o ktranslate (~100 MB) e 6 agentes snmpsim (~28 MB cada). Disco: ~6,5 GB (imagens e volumes do kind).
- **New Relic:** ~8,7 MB a cada 15 min (6,2 MB do `nri-bundle` em `lowDataMode` + 2,5 MB do ktranslate com polling de 60 s),
  ou ~0,8 GB/dia se ficar ligado direto: cerca de 25 GB/mês, um quarto da franquia gratuita de 100 GB. Derrube o lab quando não estiver usando.

### O que o lab ensinou (vale para redes reais)

- A coleta precisa da **INGEST - LICENSE** key; a User key (`NRAK-`) é recusada pelo ktranslate e pelo `nri-bundle` com 403.
- Rode o ktranslate com **`network_mode: host`** (ou `--net=host`). Na rede do Docker, o discovery pega o nome reverso do DNS do Docker
  (`nr-lab-snmp-sw-core-1.nr-lab-snmp_snmplab.`) em vez do `sysName`, e cada novo discovery duplica os aparelhos.
- O container do ktranslate roda como uid 1000 e reescreve o `snmp-base.yaml`: o arquivo montado precisa ser dele.
- **LLDP:** os perfis oficiais da maioria dos fabricantes não coletam a `lldpRemTable`, e o `lldp-mib.yml` genérico só a consulta de hora em hora.
  O mapa espera o formato de [`lab/snmp/profiles/lab-lldp.yml`](lab/snmp/profiles/lab-lldp.yml) (nome do vizinho e portas como `metric_tags`);
  numa rede real, estenda os perfis dos seus aparelhos com ele.
- Atributos que o app lê do ktranslate: `device_name`, `src_addr`, `provider`, `SysDescr`, `SysObjectID`, `SysLocation`, `if_Speed`/`if_interface_name`,
  `lldpRemSysName`/`lldpRemPortId`/`lldpLocPortId` com `Index`. `tags.site` só existe se o aparelho tiver `user_tags: {site: ...}` no `snmp-base.yaml`
  (sem isso, tudo cai no site "On-prem").
- O `nri-bundle` padrão não coleta **Ingress**. O lab liga o `newrelic-prometheus-agent` com um único job no kube-state-metrics
  (`kube_ingress_info|kube_ingress_path`, a cada 60 s, sem descoberta de pods): ~33 MB de RAM e ~2,5 MB/dia de ingest.
  O `lowDataMode` desse agente precisa ficar `false`, senão ele descarta as métricas `kube_*` no envio.

## Próximas etapas

1. **Validar numa rede real**: as consultas já foram conferidas com o laboratório local (ver "Laboratório local");
   falta testar com aparelhos de verdade e com o CDP (Cisco), que usa outra tabela.
2. **Ingress além do básico:** ingress → service já vem do `kube_ingress_path` (ver Coletores). Faltam o backend padrão
   (`defaultBackend`, que não gera `kube_ingress_path`), TLS (`kube_ingress_tls`) e recursos da Gateway API (HTTPRoute).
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
