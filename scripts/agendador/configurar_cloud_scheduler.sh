#!/usr/bin/env bash
# Disparo confiável do robô (atualizar-dados.yml) pelo Google Cloud Scheduler.
#
# Por quê: o agendamento do próprio GitHub (on.schedule) é "melhor esforço" e, neste
# repositório, disparou só 1 a 3 das 60 rodadas previstas por dia útil (ver
# docs/AGENDAMENTO_ROBO.md). O Cloud Scheduler chama a API do GitHub no horário exato
# e dispara o mesmo workflow (workflow_dispatch). O robô não muda; o cron do GitHub
# continua como reserva.
#
# Uso (no Cloud Shell, logado na conta dona do projeto, SÓ com autorização):
#   bash scripts/agendador/configurar_cloud_scheduler.sh --simular   # mostra o que faria, sem criar nada
#   bash scripts/agendador/configurar_cloud_scheduler.sh             # cria ou atualiza o job (pede o token)
#   bash scripts/agendador/configurar_cloud_scheduler.sh --status    # mostra o job e a última tentativa
#   bash scripts/agendador/configurar_cloud_scheduler.sh --pausar | --retomar | --remover
#
# O token do GitHub é lido do teclado (não fica no repositório, no histórico do shell
# nem em argumento visível no comando). Use um token "fine-grained" com acesso só a
# este repositório e permissão "Actions: Read and write", com data de expiração.
set -euo pipefail

PROJETO="${PROJETO:-seedmax-4c755}"
REGIAO="${REGIAO:-southamerica-east1}"
JOB="${JOB:-seedmax-robo-atualizar-dados}"
REPO="laisetimbira-hue/seedmax-qualidade"
WORKFLOW="atualizar-dados.yml"
# a cada 15 min, das 06h às 20h45 (horário de Brasília), de segunda a sexta — a mesma janela do cron do GitHub
AGENDA='*/15 6-20 * * 1-5'
FUSO='America/Sao_Paulo'
URI="https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches"
CORPO='{"ref":"main","inputs":{"origem":"cloud-scheduler"}}'
LOC=(--location "$REGIAO" --project "$PROJETO")

existe() { gcloud scheduler jobs describe "$JOB" "${LOC[@]}" >/dev/null 2>&1; }

case "${1:-}" in
  --simular)
    echo "Projeto: $PROJETO | região: $REGIAO | job: $JOB"
    echo "Agenda: '$AGENDA' ($FUSO)"
    echo "Chamada: POST $URI"
    echo "Corpo: $CORPO"
    echo "Nada foi criado (simulação)."
    exit 0 ;;
  --status)
    gcloud scheduler jobs describe "$JOB" "${LOC[@]}" \
      --format="table(name.basename(),state,schedule,timeZone,lastAttemptTime,status.code)"
    exit 0 ;;
  --pausar)  gcloud scheduler jobs pause  "$JOB" "${LOC[@]}"; exit 0 ;;
  --retomar) gcloud scheduler jobs resume "$JOB" "${LOC[@]}"; exit 0 ;;
  --remover) gcloud scheduler jobs delete "$JOB" "${LOC[@]}" --quiet; exit 0 ;;
  "") ;;
  *) echo "Opção desconhecida: $1" >&2; exit 2 ;;
esac

read -rsp "Token do GitHub (fine-grained, só este repositório, Actions: Read and write): " TOKEN; echo
[ -n "$TOKEN" ] || { echo "Sem token: nada foi feito." >&2; exit 1; }
case "$TOKEN" in *,*|*" "*) echo "Token com caractere inesperado: nada foi feito." >&2; exit 1 ;; esac

gcloud services enable cloudscheduler.googleapis.com --project "$PROJETO"

CABECALHOS="Accept=application/vnd.github+json,Authorization=Bearer ${TOKEN},X-GitHub-Api-Version=2022-11-28,User-Agent=seedmax-agendador,Content-Type=application/json"
COMUM=(--schedule "$AGENDA" --time-zone "$FUSO" --uri "$URI" --http-method POST
       --message-body "$CORPO" --attempt-deadline 60s --max-retry-attempts 2
       --description "SeedMAX: dispara o robô atualizar-dados.yml (workflow_dispatch, origem=cloud-scheduler)")
if existe; then
  gcloud scheduler jobs update http "$JOB" "${LOC[@]}" "${COMUM[@]}" --update-headers "$CABECALHOS"
  echo "Job atualizado: $JOB"
else
  gcloud scheduler jobs create http "$JOB" "${LOC[@]}" "${COMUM[@]}" --headers "$CABECALHOS"
  echo "Job criado: $JOB"
fi
unset TOKEN CABECALHOS
echo "Para testar agora: gcloud scheduler jobs run $JOB --location $REGIAO --project $PROJETO"
