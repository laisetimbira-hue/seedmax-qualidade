# Consulta de lote de soja para vendedores — **NÃO IMPLANTADA**

Consulta aberta para vendedores internos pelo celular: a pessoa digita o
**número completo do lote** e vê cultivar, categoria, germinação oficial,
vigor oficial, PMS de etiqueta, peneira (letra + mm), status e motivo, com
calculadora de plantio por big bags. **O SeedMAX continua fechado**: sem
login do portal, sem sugestões ao digitar, sem lista de lotes e sem nenhum
dado interno (origem, empresa, produtor/UBS, kg, bags, estoque, localização,
TZ, umidade, hipoclorito, preço).

Decisões da Laíse (2026-12-31): só soja (Inverno e Nosso Plantio fora);
próprios e comprados; só **Aprovado e Condicional**; germinação e vigor
**oficiais**; calculadora só pela germinação oficial, sem desconto de
emergência. Reprovado, pendente, status desconhecido e lote duplicado
(próprios × comprados ou repetido) respondem "lote não encontrado".

## Arquitetura

```
planilhas ──robô atual──▶ qualidade/ (LOTS, LOTES_COMPRADOS)   [fechado, como hoje]
                              │
              scripts/consulta_lote.py  (lê o publicado, filtra o recorte)
                              ▼
                   consulta_lotes_soja/  (1 doc por lote, só campos liberados)
                              │          [regras: ninguém lê pelo navegador]
              consulta-funcao/  consultaLoteSoja (Cloud Function HTTP)
                              │          busca exata + limite 30/10min por IP (hash)
                              ▼
                   consulta/index.html  (celular, estética SeedMAX)
```

Por que função intermediária e não leitura pública do Firestore: número de
lote é sequencial e previsível; sem limite de tentativas, alguém varre os
números e monta a lista de lotes e qualidades. A função busca um lote por
vez, limita por IP e devolve só a lista branca de campos.

Status: próprios pela classificação do robô (A/B/BV = Aprovado,
C = Condicional; D/X fora). Comprados pelo status manual da planilha, só
rótulos literais `APROVADO`/`APROVADA`/`CONDICIONAL` (a Central de Lotes hoje
só reconhece `APROVADO`); qualquer outro texto fica fora, sem chute.
Peneira: letra A–I com mm definidos pela Laíse (A 5,5 … I 7,50);
`P1`/`P2`/`S/P` não têm mm e aparecem como "—".

## O que falta para publicar (nada disto foi feito)

1. **Plano Blaze** no projeto `seedmax-4c755` (Cloud Functions exige;
   a ponte de login já espera o mesmo).
2. **Conta de serviço da função** `consulta-lote@seedmax-4c755.iam.gserviceaccount.com`
   com acesso de leitura/escrita só ao Firestore do projeto
   (`roles/datastore.user`), sem chave JSON.
3. **Implantar a função**: `firebase deploy --only functions:consultaLoteSoja`
   com o codebase `consulta-funcao/` (ver `firebase.json`), região
   `southamerica-east1`, invocador público.
4. **TTL** na coleção `consulta_limites`, campo `expiraEm`, para os
   contadores de limite se apagarem sozinhos.
5. **Publicar as regras** (`firestore.rules`) — a coleção reduzida e os
   contadores nascem negados para o navegador; nenhuma regra atual afrouxa.
6. **Rodar o robô da consulta** depois de cada atualização da Qualidade:
   acrescentar ao workflow `atualizar-dados.yml`, após "Rodar a atualização",
   um passo `python consulta_lote.py` no diretório `scripts` com o mesmo
   secret `FIREBASE_SERVICE_ACCOUNT`. (O app do GitHub não edita
   `.github/workflows/`; esse passo entra manualmente.) Antes da primeira
   gravação, rodar `python consulta_lote.py --simular` e conferir as
   contagens do log.
7. **Publicar a página** no Hosting em `/consulta/` e o rewrite
   `/api/consulta-lote` → função `consultaLoteSoja`: acrescentar
   `consulta/index.html` ao pacote do workflow
   `publicar-seedmax-firebase.yml` (hoje são 16 arquivos conferidos) e o
   rewrite na configuração gerada por ele. Sem o rewrite, apontar a meta
   `seedmax-consulta-url` da página para a URL da função.
8. **Compartilhar com os vendedores**: link `https://app.seedmax.com.br/consulta/`
   no WhatsApp; eles salvam na tela inicial do celular.

Enquanto 1–7 não acontecem, a página não encontra lote nenhum e nenhum dado
real fica exposto: o conjunto reduzido, mesmo gravado, continua fechado nas
regras.

## Termo de conformidade / certificado oficial

Fora desta etapa. Combinado para depois de 11/01/2027: pasta do PC do
trabalho sincronizada no Google Drive do trabalho, só com documentos
liberados, baixando pelo número do lote. Documento oficial pede proteção a
mais que o número exato (ex.: código dos vendedores) antes de abrir.
