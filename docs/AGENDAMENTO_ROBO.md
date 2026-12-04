# Agendamento do robô (atualizar-dados.yml)

## Diagnóstico (04/12/2026)

O workflow pede uma rodada a cada 15 min, das 06h às 20h45 (Brasília), de segunda a
sexta: **60 rodadas por dia útil**. O histórico do GitHub mostra outra coisa:

| Período | Rodadas agendadas por dia útil | Horários |
|---|---|---|
| 06/11 a 27/11 | 1 a 3 | espalhados, inclusive madrugada e sábado (fora da janela do cron) |
| 30/11 a 04/12 | 1 | 22:25, 11:10, 09:09, 11:46, 07:25 UTC |

- Nenhuma rodada falhou nem foi cancelada: todas as 51 terminaram com sucesso, em 30–40 s.
  Nada no robô impede a execução.
- O workflow está "active" e o cron é válido.
- A causa está no próprio GitHub: o agendamento do Actions é de **melhor esforço**.
  Em horário de carga, o GitHub atrasa ou descarta disparos. Repositórios com pouca
  atividade podem ser rebaixados, e o agendamento é desativado de vez depois de
  60 dias sem commits. Os minutos 08/23/38/53 não resolveram.
- A Central de Lotes (central-lotes.yml) tem o mesmo comportamento (51 rodadas
  agendadas no mesmo período).

Conclusão: o cron do GitHub não serve para uma atualização que precisa acontecer em minutos.

## Solução

O **Google Cloud Scheduler** (projeto `seedmax-4c755`, região `southamerica-east1`)
chama, no horário exato, a API do GitHub que dispara o mesmo workflow
(`workflow_dispatch`, `origem=cloud-scheduler`).

- O robô não muda: continua rodando da `main`, com os mesmos secrets e a mesma trava
  de concorrência (`concurrency: atualizar-dados`). Disparos sobrepostos esperam na fila.
- O cron do GitHub continua como reserva. Uma rodada a mais só reconfere o hash: se a
  planilha não mudou, nada é regravado.
- Cada rodada aparece no Actions com o nome da origem:
  "Atualizar dados (cloud-scheduler)", "(manual)" ou "(agendado GitHub)".
- Custo: o Cloud Scheduler tem 3 jobs gratuitos por conta de faturamento. Este é um job.

## Credencial

O Cloud Scheduler precisa de um token do GitHub:

- tipo **fine-grained**;
- acesso **só ao repositório seedmax-qualidade**;
- permissão **Actions: Read and write** (nenhuma outra);
- **com data de expiração**. Ao renovar, rode o script de novo.

O script lê o token do teclado. O token não entra no repositório, no histórico do
shell nem nos argumentos visíveis do comando. Ele fica guardado no cabeçalho do job do
Cloud Scheduler, visível apenas a quem tem acesso ao projeto no Google Cloud. Com esse
token, só é possível disparar workflows deste repositório.

## Como configurar (exige autorização)

No Cloud Shell:

```bash
cd ~/seedmax-qualidade && git pull
bash scripts/agendador/configurar_cloud_scheduler.sh --simular    # confere, não altera nada
bash scripts/agendador/configurar_cloud_scheduler.sh              # troca o token do job existente
bash scripts/agendador/configurar_cloud_scheduler.sh --verificar  # "tokens no cabeçalho: 1 | OK"
bash scripts/agendador/configurar_cloud_scheduler.sh --status
```

- **Sem opção:** só troca o cabeçalho `Authorization` do job
  `seedmax-robo-atualizar-dados`. Agenda (`*/15 6-20 * * 1-5`), fuso
  (`America/Sao_Paulo`), URI, corpo e estado (ativo ou pausado) ficam como estão.
  Se o job não existir, nada é criado.
- **`--criar`:** só cria o job se ele ainda não existir. Se já existir, apenas troca o token.
- **Validação do token:** cole o token **uma única vez**. O script aceita só um token
  `github_pat_…` ou `ghp_…` e remove espaços, quebras de linha e o prefixo `Bearer `,
  se vier junto. Se o que foi colado tiver dois tokens, ou estiver em outro formato,
  o script recusa e não altera nada.
- **Saída sem o token:** o token não aparece na saída. Os comandos do `gcloud` que
  devolvem o job (com os cabeçalhos) rodam com `--format=none`, e a conferência mostra
  só `Bearer <token oculto>`.
- **Não use** `gcloud scheduler jobs describe` sem `--format`: ele imprime os
  cabeçalhos, inclusive o token. Use `--status` ou `--verificar`.

Para pausar, retomar ou remover: `--pausar`, `--retomar` ou `--remover`.

### Token por arquivo (quando o terminal não aceita colar no campo oculto)

```bash
bash scripts/agendador/configurar_cloud_scheduler.sh --preparar-arquivo   # cria ~/.config/seedmax/github-token vazio (600)
cloudshell edit ~/.config/seedmax/github-token                            # cole o token numa linha e salve
bash scripts/agendador/configurar_cloud_scheduler.sh --token-arquivo     # troca o token e apaga o arquivo
bash scripts/agendador/configurar_cloud_scheduler.sh --verificar
```

- **Onde fica:** o arquivo fica fora do repositório, com diretório 700 e arquivo 600.
  O `.gitignore` também cobre `*github-token*` e `*.token`.
- **Quando é recusado:** se o arquivo estiver dentro de um repositório Git, puder ser
  lido por outros usuários, não for seu, for um link simbólico ou tiver mais de uma
  linha com conteúdo. Nesses casos o job não é alterado.
- **Quando é apagado:** sempre ao final, com sucesso, erro ou Ctrl+C. O script
  sobrescreve o conteúdo antes de apagar (`shred`).
- **O que não muda:** como na entrada pelo teclado, só o `Authorization` muda. O job
  continua com o mesmo cron, o mesmo fuso e o mesmo estado (por exemplo, PAUSED).

### Incidente de 04/12/2026

Na primeira configuração, o cabeçalho ficou com o token **repetido**
(`Bearer <token><token>`). Além disso, o `gcloud` imprimiu o job com o cabeçalho no
terminal. As duas causas foram corrigidas no script.

Um token que apareceu na tela deve ser **revogado** no GitHub
(Settings → Developer settings → Fine-grained tokens). Depois, gere um novo e rode o
script de novo para gravá-lo no job.
