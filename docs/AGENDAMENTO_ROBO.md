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

## Como ativar (exige autorização)

No Cloud Shell:

```bash
cd ~/seedmax-qualidade && git pull
bash scripts/agendador/configurar_cloud_scheduler.sh --simular   # confere, não cria nada
bash scripts/agendador/configurar_cloud_scheduler.sh             # cria o job (pede o token)
gcloud scheduler jobs run seedmax-robo-atualizar-dados --location southamerica-east1   # teste imediato
bash scripts/agendador/configurar_cloud_scheduler.sh --status
```

Para pausar, retomar ou remover: `--pausar`, `--retomar` ou `--remover`.
