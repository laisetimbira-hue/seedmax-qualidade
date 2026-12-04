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
#   bash scripts/agendador/configurar_cloud_scheduler.sh             # troca o token do job EXISTENTE (não cria outro)
#   bash scripts/agendador/configurar_cloud_scheduler.sh --criar     # cria o job, só se ainda não existir
#   bash scripts/agendador/configurar_cloud_scheduler.sh --status    # job e última tentativa (sem cabeçalhos)
#   bash scripts/agendador/configurar_cloud_scheduler.sh --verificar # confere o Authorization sem exibir o token
#   bash scripts/agendador/configurar_cloud_scheduler.sh --pausar | --retomar | --remover
#
# Token por arquivo (quando o terminal não aceita colar no campo oculto):
#   bash scripts/agendador/configurar_cloud_scheduler.sh --preparar-arquivo   # cria o arquivo vazio, só seu (600)
#   (abra o arquivo no editor do Cloud Shell, cole o token, salve)
#   bash scripts/agendador/configurar_cloud_scheduler.sh --token-arquivo     # lê, apaga o arquivo e troca o token
# O arquivo padrão fica FORA do repositório: ~/.config/seedmax/github-token (outro caminho:
# --token-arquivo CAMINHO). O script recusa arquivo dentro de um repositório Git, com
# permissão para outros usuários ou que não seja seu, e APAGA o arquivo ao terminar,
# com sucesso ou erro. O token nunca é exibido.
#
# Token do GitHub: "fine-grained", só este repositório, "Actions: Read and write", com
# expiração. É lido do teclado, sem eco, e validado: um único token, sem "Bearer",
# espaços ou quebras. O token nunca é impresso: os comandos do gcloud que devolvem o job
# (com os cabeçalhos) rodam com --format=none, e a conferência só mostra a forma mascarada.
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
ARQ_PADRAO="${HOME}/.config/seedmax/github-token"

existe() { gcloud scheduler jobs describe "$JOB" "${LOC[@]}" --format='value(name)' >/dev/null 2>&1; }

# Lê o Authorization do job e mostra só a forma: "Bearer github_pat_<TOKEN>" e quantos tokens há.
verificar() {
  gcloud scheduler jobs describe "$JOB" "${LOC[@]}" --format=json | python3 -c '
import json, re, sys
d = json.load(sys.stdin); h = (d.get("httpTarget") or {}).get("headers") or {}
a = h.get("Authorization", "")
n = len(re.findall(r"github_pat_|ghp_", a))
ok = n == 1 and re.fullmatch(r"Bearer (github_pat_[A-Za-z0-9_]{20,255}|ghp_[A-Za-z0-9]{36})", a) is not None
print("Job:", d.get("name", "").rsplit("/", 1)[-1], "| estado:", d.get("state"), "| agenda:", d.get("schedule"), "| fuso:", d.get("timeZone"))
print("Authorization:", "Bearer <token oculto>" if a.startswith("Bearer ") else "<ausente ou fora do formato>", "| tokens no cabeçalho:", n, "|", "OK" if ok else "PRECISA CORRIGIR")
sys.exit(0 if ok else 1)'
}

# Lê o token do teclado (sem eco) e devolve em TOKEN; recusa formato inesperado sem mostrar o valor.
ler_token() {
  local bruto
  if [ -n "${ARQ_TOKEN:-}" ]; then
    ler_arquivo_token "$ARQ_TOKEN" || return 1
    bruto="$CONTEUDO"; CONTEUDO=
  else
    IFS= read -rsp "Token do GitHub (fine-grained, só este repositório, Actions: Read and write): " bruto; echo
  fi
  bruto="${bruto//$'\r'/}"
  bruto="${bruto#"${bruto%%[![:space:]]*}"}"; bruto="${bruto%"${bruto##*[![:space:]]}"}"   # espaços nas pontas
  case "$bruto" in "Bearer "*|"bearer "*|"token "*) bruto="${bruto#* }" ;; esac            # prefixo colado junto
  local n; n=$( (grep -o -E 'github_pat_|ghp_' <<<"$bruto" || true) | wc -l)
  if [ -z "$bruto" ]; then echo "Sem token: nada foi feito." >&2; return 1; fi
  if [ "$n" -ne 1 ]; then echo "Encontrei $n tokens no que foi colado (esperado: 1). Cole o token uma única vez. Nada foi feito." >&2; return 1; fi
  if ! [[ "$bruto" =~ ^(github_pat_[A-Za-z0-9_]{20,255}|ghp_[A-Za-z0-9]{36})$ ]]; then
    echo "Token fora do formato esperado (${#bruto} caracteres). Nada foi feito." >&2; return 1
  fi
  TOKEN="$bruto"
}

# Apaga o arquivo do token (sobrescreve antes, quando possível).
apagar_arquivo_token() {
  local f="$1"
  [ -e "$f" ] || return 0
  if command -v shred >/dev/null 2>&1; then shred -u -z "$f" 2>/dev/null || rm -f -- "$f"; else rm -f -- "$f"; fi
  [ ! -e "$f" ] && echo "Arquivo do token apagado: $f"
}

# Lê o token de um arquivo protegido; devolve em CONTEUDO. O arquivo é apagado pelo trap de saída.
ler_arquivo_token() {
  local f="$1" dir modo dono
  if [ -L "$f" ] || [ ! -f "$f" ]; then echo "Arquivo do token não encontrado (ou não é um arquivo comum): $f. Nada foi feito." >&2; return 1; fi
  dir="$(cd "$(dirname -- "$f")" && pwd -P)"
  if git -C "$dir" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "O arquivo do token está dentro de um repositório Git ($dir). Use um caminho fora do repositório, por exemplo $ARQ_PADRAO. Nada foi feito." >&2; return 1
  fi
  modo="$(stat -c '%a' -- "$f")"; dono="$(stat -c '%u' -- "$f")"
  if [ "$dono" != "$(id -u)" ]; then echo "O arquivo do token não é seu. Nada foi feito." >&2; return 1; fi
  if [ $(( 8#$modo & 8#077 )) -ne 0 ]; then
    echo "O arquivo do token pode ser lido por outros usuários (permissão $modo). Rode: chmod 600 $f. Nada foi feito." >&2; return 1
  fi
  if [ "$(stat -c '%s' -- "$f")" -gt 1024 ]; then echo "O arquivo do token é grande demais para conter só um token. Nada foi feito." >&2; return 1; fi
  CONTEUDO="$(head -n 1 -- "$f")"
  if [ -n "$(tail -n +2 -- "$f" | tr -d '[:space:]')" ]; then
    CONTEUDO=; echo "O arquivo do token tem mais de uma linha com conteúdo: deixe só o token. Nada foi feito." >&2; return 1
  fi
}

# Cria o arquivo vazio, só do usuário (diretório 700, arquivo 600), fora do repositório.
preparar_arquivo_token() {
  local f="$1" dir
  dir="$(dirname -- "$f")"
  ( umask 077; mkdir -p -- "$dir" )
  if git -C "$dir" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "Esse caminho está dentro de um repositório Git. Escolha outro, por exemplo $ARQ_PADRAO." >&2; return 1
  fi
  if [ -e "$f" ] && [ -s "$f" ]; then echo "Já existe um arquivo com conteúdo em $f: não foi alterado." >&2; return 1; fi
  ( umask 077; : > "$f" ); chmod 600 -- "$f"
  echo "Arquivo criado (permissão 600, só você lê): $f"
  echo "1. Abra no editor do Cloud Shell:  cloudshell edit $f   (ou: nano $f)"
  echo "2. Cole o token numa única linha e salve."
  local cmd="bash scripts/agendador/configurar_cloud_scheduler.sh --token-arquivo"
  [ "$f" = "$ARQ_PADRAO" ] || cmd="$cmd $f"
  echo "3. Rode: $cmd   (o arquivo é apagado ao final)"
}

CRIAR=0; ARQ_TOKEN=""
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
  --verificar) verificar; exit $? ;;
  --pausar)  gcloud scheduler jobs pause  "$JOB" "${LOC[@]}" --format=none; exit 0 ;;
  --retomar) gcloud scheduler jobs resume "$JOB" "${LOC[@]}" --format=none; exit 0 ;;
  --remover) gcloud scheduler jobs delete "$JOB" "${LOC[@]}" --quiet --format=none; exit 0 ;;
  --preparar-arquivo) preparar_arquivo_token "${2:-$ARQ_PADRAO}"; exit $? ;;
esac
while [ $# -gt 0 ]; do
  case "$1" in
    --criar) CRIAR=1 ;;
    --token-arquivo)
      if [ -n "${2:-}" ] && [ "${2#--}" = "$2" ]; then ARQ_TOKEN="$2"; shift; else ARQ_TOKEN="$ARQ_PADRAO"; fi ;;
    *) echo "Opção desconhecida: $1" >&2; exit 2 ;;
  esac
  shift
done
# o arquivo do token é apagado ao sair, com sucesso ou erro (inclusive Ctrl+C)
if [ -n "$ARQ_TOKEN" ]; then trap 'apagar_arquivo_token "$ARQ_TOKEN"' EXIT; trap 'exit 130' INT TERM; fi

if existe; then
  [ "$CRIAR" = 1 ] && echo "O job $JOB já existe: só o token será trocado (nenhum job novo)."
  ler_token || exit 1
  # Só o cabeçalho Authorization é substituído (o valor antigo é descartado, não somado).
  # Agenda, fuso, URI, corpo e estado (ativo/pausado) do job ficam como estão.
  # --format=none: o gcloud devolveria o job inteiro, com o token, na saída do terminal.
  gcloud scheduler jobs update http "$JOB" "${LOC[@]}" --format=none \
    --update-headers "Authorization=Bearer ${TOKEN}" >/dev/null
  unset TOKEN
  echo "Token do job $JOB substituído."
else
  if [ "$CRIAR" != 1 ]; then
    echo "O job $JOB não foi encontrado em $REGIAO. Nada foi criado; para criar, use --criar." >&2; exit 1
  fi
  ler_token || exit 1
  gcloud services enable cloudscheduler.googleapis.com --project "$PROJETO" --format=none
  gcloud scheduler jobs create http "$JOB" "${LOC[@]}" --format=none \
    --schedule "$AGENDA" --time-zone "$FUSO" --uri "$URI" --http-method POST \
    --message-body "$CORPO" --attempt-deadline 60s --max-retry-attempts 2 \
    --description "SeedMAX: dispara o robô atualizar-dados.yml (workflow_dispatch, origem=cloud-scheduler)" \
    --headers "Accept=application/vnd.github+json,Authorization=Bearer ${TOKEN},X-GitHub-Api-Version=2022-11-28,User-Agent=seedmax-agendador,Content-Type=application/json" >/dev/null
  unset TOKEN
  echo "Job criado: $JOB"
fi
verificar
echo "Para testar agora: gcloud scheduler jobs run $JOB --location $REGIAO --project $PROJETO"
