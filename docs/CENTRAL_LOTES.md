# Central de Lotes — fase 1 (somente leitura)

Integra Qualidade → TSI → RASTREL → Expedição usando o **lote** como elo.
Nesta fase a Central **só consulta e resume**. Nenhum módulo escreve no outro
e nada é gravado no TSI nem no RASTREL.

```
 Qualidade (seedmax)         TSI (estoquetsi)            RASTREL (rastreabilidade-a511a)
 qualidade/* (robô)          lotesTratamento             bags
        │ leitura                    │ leitura (WIF, só leitura)  │ leitura (WIF, só leitura)
        └──────────────┬─────────────┴──────────────┬─────────────┘
                       ▼                            
        GitHub Actions: "Central de Lotes" (scripts/central_lotes.py), de hora em hora
                       │ grava SÓ o resumo
                       ▼
        seedmax: lots/{lotId}   ──►  app.seedmax.com.br → aba "Central de Lotes" (somente leitura)
```

## Identificador

* `lotId = SAFRA_LOTE` — ex.: `SOJA2526_26S133C`
* `lotCode` = `26S133C` (maiúsculas, sem espaços nem ponto no fim), `crop` = `SOJA2526`
* **Cadastro Mestre (nov/2026):** a chave é sempre `SAFRA_ATIVA` + código, venha o lote de onde
  vier. Lote fora da Qualidade recebe `safraPresumida: true` (antes era `SEMSAFRA_<lote>`, que virava
  um segundo documento quando o lote chegava na Qualidade). Os documentos `SEMSAFRA_*` antigos não são
  apagados: ficam `presente: false` com `substituidoPor: <lotId>`.
* TSI: `sourceLotId` (lote que entrou) e `treatedLotId` (lote que saiu); iguais quando o
  código não muda. Gravados pelo próprio TSI em cada linha de lote das ordens novas. `parentLotIds` fica vazio — só para mistura/divisão no futuro.
* Os registros atuais dos módulos **não são alterados**.

## Cadastro Mestre de Lotes (nov/2026)

`lots/` é a **união** `Qualidade ∪ TSI ∪ RASTREL`: o lote aparece na Central se existir em
qualquer uma das três fontes, e o mesmo código nunca gera dois documentos.

* Cada fonte preenche só o próprio bloco: `qualidade{}` (resultados laboratoriais, classe,
  aprovação — **só** da planilha/Drive), `tsi{}` (ordens) e `rastrel{}` (bags, tags, expedição).
  Bloco ausente = `null`, com o estado de sempre: `qualidadeStatus: NÃO ENCONTRADO`,
  `tsiStatus: SEM ORDEM COM LOTE`, `rastrelStatus: SEM BAGS`, etapa `INDETERMINADO`/`PENDENTE`.
* `origens = {qualidade, tsi, rastrel}` (true/false) diz em quais fontes o lote existe.
* Quando o lote aparece depois em outra fonte, o MESMO documento é atualizado (merge pelo `hash`).
* Alertas novos (nível AVISO): `rastrel_sem_qualidade`, `tsi_sem_qualidade`. Lote só na
  Qualidade não gera alerta de erro — está numa etapa anterior do fluxo.
* O log do robô mostra a contagem por origem, a união e as mesclas (`Cadastro Mestre: {...}`).

## Modelo `lots/{lotId}`

| Campo | Origem | Observação |
|---|---|---|
| `lotId`, `lotCode`, `crop`/`safra` | calculado | |
| `cultivar`, `cultivarNome`, `categoria`, `peneira`, `pms` | Qualidade | fonte oficial |
| `qualidadeStatus` | Qualidade | Verão: APROVADO (A, B) · CONDICIONAL (C, BV) · REPROVADO (D) · PENDENTE (X). Inverno (produção própria): status de qualidade calculado com germinação, vigor e pureza pela mesma função da tela (`scripts/status_qualidade_inverno.mjs` → `invStatusQualidade`): Aprovado → APROVADO, Condicional → CONDICIONAL, Reprovado → REPROVADO, Revisão técnica / Aguardando resultados / cálculo indisponível → PENDENTE. Comprado sem "APROVADO" → PENDENTE · NÃO ENCONTRADO |
| `qualidadeClasse` | Qualidade | A, B, C, BV, D, X |
| `qualidade{}` | Qualidade | rótulo, germ., vigor, PMS, bags, kg |
| `tsiStatus` | TSI | CONCLUÍDO · EM ANDAMENTO · SEM ORDEM COM LOTE · NÃO CONECTADO |
| `sourceLotId`, `treatedLotId`, `tsi{ordens[]}` | TSI | só ordens que informam o lote de semente |
| `rastrelStatus` | RASTREL | COMPLETO · PARCIAL · COM BAGS · SEM BAGS · NÃO CONECTADO |
| `totalBags` | Qualidade | bags previstos |
| `taggedBags`, `rastrel{}` | RASTREL | bags com tag, expedidos, em estoque, tratamento |
| `situacao`, `motivo` | calculado | ver abaixo |
| `divergencias[]` | calculado | `{campo, tipo: divergencia/aviso, texto, qualidade, tsi, rastrel}` |
| `modulos[]`, `presente`, `hash`, `lastUpdate` | robô | `presente=false` quando o lote sumiu da origem (nunca apaga) |

## Central V2 (nov/2026): alertas em 3 níveis e linha do tempo

Cada item de `divergencias[]` tem agora `nivel` e `codigo` (o campo `tipo` continua, por
compatibilidade: `divergencia` só no nível DIVERGENCIA). `alertasPorNivel` traz a contagem.

| Nível | Quando | Códigos |
|---|---|---|
| **DIVERGENCIA** | dois módulos informam dados incompatíveis | `cultivar`, `categoria`, `peneira`, `pms`, `bags`, `movimentado_reprovado` |
| **AVISO** | merece atenção, não é necessariamente erro | `codigo_lote`, `peso_bag`, `bags_sem_peso`, `tratamento_sem_ordem`, `multiplos_tratamentos`, `movimentado_sem_aprovacao`, `lotid_diferente`, `varios_lotes_tratados` |
| **PENDENCIA** | falta informação para concluir o fluxo | `aprovado_sem_tsi`, `tsi_sem_rastrel`, `rastrel_sem_tsi`, `bags_sem_tag`, `fora_da_qualidade`, `sem_bags_previstos` |

"Aprovado na Qualidade, mas nenhuma ordem TSI informa este lote" é **pendência**, nunca
divergência (o histórico do TSI tem muitas ordens sem lote).

`etapas` = `{qualidade, tsi, rastrel, expedicao}`, cada uma `{estado, texto}` com estado
`CONCLUIDO`, `EM_ANDAMENTO`, `PENDENTE` ou `INDETERMINADO`. Regra: só evidência da própria
etapa — uma etapa nunca vira concluída porque uma etapa posterior existe.

| Etapa | Concluído | Em andamento | Pendente | Indeterminado |
|---|---|---|---|---|
| Qualidade | aprovado (A, B, comprado APROVADO) | — | condicional, em análise, **reprovado** | lote fora da Qualidade |
| TSI | todas as ordens com o lote concluídas | há ordem aberta | aprovado sem ordem / aguardando Qualidade | bags no RASTREL sem ordem com lote; fora da Qualidade; TSI não conectado |
| RASTREL | tags ≥ bags previstos | parte dos previstos com tag | sem bags | sem bags previstos na Qualidade; não conectado |
| Expedição | todos os bags expedidos (e ≥ previstos) | parte expedida | nenhum expedido / sem bags | RASTREL não conectado |

Lotes cuja cultivar veio só do TSI/RASTREL ("Zeus") recebem o código da Qualidade
("55I57RSF IPRO"), para filtro e resumo por cultivar juntarem o mesmo material.

Tela (aba Central de Lotes): 8 cards clicáveis, abas *Lotes* / *Resumo por cultivar*, filtros
(+ nível de alerta, "só com alerta", "em mais de um módulo"), busca por lote, cultivar, nome
comercial e N° da ordem TSI, detalhe do lote em painel (aberto sob demanda), tabela em blocos
de 300 linhas. Uma leitura de `lots/` por abertura da aba, sem listeners.

## Sacaria do RASTREL (dez/2026)

Além dos `bags`, a Central lê do RASTREL (só leitura, mesma credencial) as coleções `sacaria`
(pilhas de sacas e paletes NFC, saldo em SC) e `sacaria_movs` (entradas, saídas, estornos e
correções). Se a leitura falhar, a Central segue só com os bags (aviso no log).

* **Lote:** a sacaria não grava safra. O código do lote é casado com o lote que já existe na
  Qualidade, no TSI ou nos bags (um só candidato; com o mesmo código no Verão e no Inverno, fica o
  da safra da espécie). Sem correspondência, a espécie decide: Soja/vazio → `SOJA2526_<lote>`;
  Trigo, Aveia… → `INV2626_<CULTURA>_<lote>`, com `sacaria.lotIdPresumido: true`.
* **Bloco `sacaria`** (só nos lotes que têm sacas — os demais documentos e o `hash` não mudam):
  `pilhas`, `paletes`, `esgotadas`, `emEstoqueSC`, `entradaSC`, `saidasSC{destino: SC}`,
  `expedidoSC`, `industriaSC`, `estornadoSC`, `correcoes`, `ocs[]`, `cultivares{}`,
  `tratamentos{}`, `lotIdPresumido`. As saídas já descontam os estornos; OC de saída estornada
  não entra em `ocs`. `origens.sacaria = true` e o módulo `RASTREL` passam a valer para o lote.
* **Etapas:** lote **só em sacas** (sem bags): RASTREL fica INDETERMINADO ("bags previstos não se
  aplicam") e a Expedição é calculada pelas sacas (mesmos estados dos bags: PENDENTE,
  EM_ANDAMENTO, CONCLUIDO, INDUSTRIA, MISTO). Lote com bags e sacas: etapas pelos bags (como antes).
* **Alertas:** sacas de lote reprovado entram no `movimentado_reprovado`; sacas de lote fora da
  Qualidade geram `rastrel_sem_qualidade` (aviso). A situação do lote continua calculada pelos bags.
* **Tela:** o detalhe do lote mostra o bloco "Sacaria (SC)" dentro da seção RASTREL.

## Situação do lote

| Situação | Regra |
|---|---|
| QUALIDADE PENDENTE | Qualidade não aprovada (condicional, reprovada ou pendente) e o lote não aparece no TSI nem no RASTREL |
| LIBERADO PARA TSI | Aprovado; nenhuma ordem do TSI registra o lote; nenhum bag no RASTREL |
| EM TSI | Aprovado; há ordem **aberta** no TSI com este lote |
| AGUARDANDO RASTREL | Aprovado; TSI concluído; nenhum bag com tag |
| RASTREANDO | Aprovado; TSI concluído; parte dos bags previstos com tag |
| PRONTO | Aprovado; TSI concluído; todos os bags previstos com tag |
| INDETERMINADO | Os dados não permitem decidir: lote fora da Qualidade; lote não aprovado mas já tratado/rastreado; bags no RASTREL sem ordem com lote no TSI; módulo não conectado |

Limitação conhecida: das 255 ordens antigas do TSI, só as importadas do PDF (22) informam o
lote de semente. Por isso "LIBERADO PARA TSI" quer dizer "o TSI não tem ordem com este
lote", e lotes com bags no RASTREL mas sem ordem com lote ficam INDETERMINADO.

### Lote obrigatório no TSI (desde nov/2026)

* O lote de semente é obrigatório para **fechar** uma ordem (e para "Tratar novo lote", que já
  fecha na hora):
  * "Tratar novo lote": bloco *Lotes de semente* (origem, lote tratado se o código mudar, kg);
  * "Importar PDF": o fluxo continua igual. PDF **sem lote entra normalmente**, marcado
    `LOTE PENDENTE` (`lotePendente: true`, `lotesDetalhe: []`); o botão "Informar lote" grava o
    lote depois (sem mexer no estoque) e "Fechar ordem" fica bloqueado até isso;
  * "Fechar ordem": usa os lotes já gravados na ordem (do PDF ou informados).
* Cada linha de `lotesDetalhe` passa a ter `sourceLotCode`, `sourceLotId`, `treatedLotCode`,
  `treatedLotId` (mesma regra de `codigo_lote`/`montar_lot_id`). A ordem guarda também `safra`,
  `sourceLotIds[]`, `treatedLotIds[]`. Linhas digitadas à mão têm `fonteLote: "manual"` e já
  gravam o código no formato padrão.
* O robô usa `sourceLotCode`/`treatedLotCode` quando existem (senão, `origem`/`destino`).
  Se o `sourceLotId` gravado pelo TSI for diferente do `lotId` da Central (ex.: lote fora da
  Qualidade → `SEMSAFRA_`), o lote recebe o **aviso** `lotId`. Ordens abertas com lote pendente
  não entram no vínculo e são contadas no log.
* Ordens antigas não são alteradas e nenhum lote histórico é preenchido automaticamente.
  As regras do Firestore do TSI ainda **não** exigem o lote (a exigência está na tela);
  exigir também nas regras é uma etapa futura, a propor e testar.

### Safra ativa (um lugar por sistema)

| Sistema | Onde | Valor atual |
|---|---|---|
| TSI | `estoquetsi/index.html` → `const SAFRA_ATIVA` (bloco "SAFRA ATIVA", logo antes do `firebaseConfig`) | `SOJA2526` |
| Central | `scripts/central_lotes.py` → `SAFRA_ATIVA` | `SOJA2526` |

Os dois sistemas estão em projetos/domínios separados e o TSI grava o identificador no
momento em que a ordem é salva; por isso a safra **não** é buscada de outro site em tempo real
(se a busca falhasse, ordens poderiam sair com a safra errada). Na virada, trocar os dois
juntos. O robô avisa no log quando encontra ordens do TSI com safra diferente da ativa, e cada
lote nessa situação recebe o aviso `lotId`.

## Sincronização

* Workflow `.github/workflows/central-lotes.yml`: agendado de hora em hora (07h–19h, seg–sáb — o GitHub
  descarta muitas dessas execuções), **logo após cada execução do robô da Qualidade** e manual.
* Lê a Qualidade do próprio `seedmax`, o TSI (`lotesTratamento`, só os campos necessários)
  e o RASTREL (`bags`, só os campos necessários).
* Regrava só os lotes cujo resumo mudou (`hash`). Nunca apaga.
* **Intervalo mínimo entre leituras (dez/2026):** cada sincronização lê **todos** os bags do
  RASTREL. Disparada após cada execução do robô da Qualidade (~60 por dia), passava da cota diária
  gratuita de leituras do Firestore do RASTREL (erro `429 Quota exceeded`, que também afeta o app).
  Agora o job `decidir` (sem credencial, sem Firestore) consulta na API do GitHub a última
  **tentativa** do job `sincronizar` (sucesso ou falha) e só libera uma nova leitura depois de
  `CENTRAL_INTERVALO_MIN` minutos (variável do repositório; padrão **60**; `0` desliga). As
  execuções dentro do intervalo terminam com `sincronizar` *skipped*. Disparo manual sempre roda.
  Se a API do GitHub não responder, sincroniza como antes. Com 60 min: no máximo ~24 leituras
  completas por dia. Cota esgotada mesmo assim → mensagem clara no log (`::error::Cota de leituras…`).
* Cada módulo só é lido quando a variável do repositório estiver ligada:
  `CENTRAL_TSI = sim`, `CENTRAL_RASTREL = sim`. Desligado → "NÃO CONECTADO".
* Antes de ler, o robô tenta **uma escrita impossível** (documento inexistente, pré-condição
  de 2000) em cada módulo e exige que ela seja **recusada por permissão**. Se não for, para
  sem gravar nada.

## Credenciais (sem chave JSON permanente)

* **TSI e RASTREL:** Workload Identity Federation. O GitHub prova a identidade por OIDC e o
  Google entrega um token de ~1 hora da conta `central-lotes-leitura@<projeto>`, que só tem
  `roles/datastore.viewer` (Leitor do Cloud Datastore). Nenhuma chave é criada.
* O pool `github` (no projeto `seedmax-4c755`) só aceita o repositório
  `laisetimbira-hue/seedmax-qualidade` (pelo **ID numérico** do repositório e do dono, que
  não podem ser reaproveitados por outra conta) e só a branch `main`.
* **seedmax (gravar `lots/`):** a mesma credencial que o robô da Qualidade já usa.
* As chaves do repositório `seedmax-backups` **não** são usadas aqui.
* Limitação do Firestore: o papel de leitor vale para o banco inteiro do projeto (não dá
  para restringir por coleção via IAM). O robô lê apenas `lotesTratamento` e `bags`.

### Configuração (uma vez, no Cloud Shell, logado como dona dos projetos)

```bash
REPO_ID=1444336147; OWNER_ID=286724932; CENTRAL=seedmax-4c755; CENTRAL_NUM=261583026851

gcloud services enable iam.googleapis.com sts.googleapis.com iamcredentials.googleapis.com --project=$CENTRAL
gcloud iam workload-identity-pools create github --project=$CENTRAL --location=global \
  --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc seedmax-qualidade --project=$CENTRAL \
  --location=global --workload-identity-pool=github --display-name="seedmax-qualidade" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository_id=='$REPO_ID' && assertion.repository_owner_id=='$OWNER_ID' && assertion.ref=='refs/heads/main'"

for P in estoquetsi rastreabilidade-a511a; do
  gcloud services enable iamcredentials.googleapis.com --project=$P
  gcloud iam service-accounts create central-lotes-leitura --project=$P \
    --display-name="Central de Lotes (somente leitura)"
  gcloud projects add-iam-policy-binding $P --condition=None \
    --member="serviceAccount:central-lotes-leitura@$P.iam.gserviceaccount.com" \
    --role="roles/datastore.viewer"
  gcloud iam service-accounts add-iam-policy-binding central-lotes-leitura@$P.iam.gserviceaccount.com \
    --project=$P --role="roles/iam.workloadIdentityUser" \
    --member="principalSet://iam.googleapis.com/projects/$CENTRAL_NUM/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"
done
```

Depois: GitHub → `seedmax-qualidade` → Settings → Secrets and variables → Actions →
**Variables** → `CENTRAL_TSI = sim` e `CENTRAL_RASTREL = sim` → Actions → "Central de
Lotes" → Run workflow. O passo "Provar que TSI/RASTREL estão somente leitura" tem de
mostrar "escrita RECUSADA" nos dois.

### Desligar / voltar atrás

* Parar a leitura: apagar as variáveis `CENTRAL_TSI` / `CENTRAL_RASTREL`.
* Revogar o acesso: `gcloud iam service-accounts delete central-lotes-leitura@<projeto>.iam.gserviceaccount.com --project=<projeto>`
  (só remove o acesso da Central; não toca nos dados).
* A Central não grava nos módulos, então não há o que desfazer neles.
