"""Central de Lotes — intervalo mínimo entre leituras completas dos módulos.

Cada sincronização lê TODOS os bags do RASTREL (e as ordens do TSI). Disparada depois de
cada execução do robô da Qualidade (~60 por dia), passava da cota diária gratuita de leituras
do Firestore do RASTREL (erro 429 "Quota exceeded"), que também é usada pelo próprio app.

Este passo roda ANTES de qualquer credencial ou leitura do Firestore: consulta na API do GitHub
quando o job "sincronizar" foi TENTADO pela última vez (com sucesso ou falha — uma tentativa que
falhou também gastou leituras) e só libera uma nova leitura depois de CENTRAL_INTERVALO_MIN
minutos (padrão 60). Disparo manual (workflow_dispatch) sempre roda.

Saída (para $GITHUB_OUTPUT): rodar=true|false. O motivo vai para o log (stderr).
Uso no workflow: python3 scripts/central_intervalo.py >> "$GITHUB_OUTPUT"
"""
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone

INTERVALO_PADRAO_MIN = 60
TOLERANCIA_MIN = 3          # os disparos não caem no minuto exato
JOB = "sincronizar"
TENTOU = {"success", "failure", "cancelled", "timed_out"}
MAX_EXECUCOES = 20          # execuções recentes consultadas (as puladas dominam a lista)


def _data(s):
    return datetime.fromisoformat(str(s).replace("Z", "+00:00")) if s else None


def intervalo_min(valor):
    try:
        v = int(str(valor).strip())
        return v if v >= 0 else INTERVALO_PADRAO_MIN
    except (TypeError, ValueError):
        return INTERVALO_PADRAO_MIN


def ultima_tentativa(execucoes, jobs_da_execucao, execucao_atual=None, limite=MAX_EXECUCOES):
    """Início da última tentativa do job 'sincronizar' (datetime UTC) ou None.
    execucoes: lista da API (mais recente primeiro); jobs_da_execucao(id) -> lista de jobs."""
    for ex in (execucoes or [])[:limite]:
        if str(ex.get("id")) == str(execucao_atual):
            continue
        for j in jobs_da_execucao(ex["id"]) or []:
            if j.get("name") == JOB and j.get("conclusion") in TENTOU and j.get("started_at"):
                return _data(j["started_at"])
    return None


def decidir(evento, agora, ultima, intervalo):
    """(rodar, motivo)."""
    if evento == "workflow_dispatch":
        return True, "disparo manual: sempre sincroniza"
    if intervalo == 0:
        return True, "intervalo mínimo desligado (CENTRAL_INTERVALO_MIN=0)"
    if ultima is None:
        return True, "nenhuma tentativa recente encontrada"
    decorrido = (agora - ultima).total_seconds() / 60
    if decorrido + TOLERANCIA_MIN >= intervalo:
        return True, f"última leitura há {decorrido:.0f} min (intervalo {intervalo} min)"
    return False, (f"última leitura há {decorrido:.0f} min; próxima depois de {intervalo} min "
                   f"(poupa a cota de leituras do Firestore) — nada lido nem gravado")


def _api(caminho, token):
    req = urllib.request.Request("https://api.github.com" + caminho, headers={
        "Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "central-lotes"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def main():
    evento = os.environ.get("EVENTO", "")
    intervalo = intervalo_min(os.environ.get("CENTRAL_INTERVALO_MIN") or INTERVALO_PADRAO_MIN)
    try:
        repo, token, wf = os.environ["REPOSITORIO"], os.environ["GH_TOKEN"], os.environ.get("WORKFLOW_ARQUIVO", "central-lotes.yml")
        execs = _api(f"/repos/{repo}/actions/workflows/{wf}/runs?status=completed&per_page={MAX_EXECUCOES}", token)["workflow_runs"]
        ultima = ultima_tentativa(execs, lambda i: _api(f"/repos/{repo}/actions/runs/{i}/jobs", token)["jobs"],
                                  os.environ.get("EXECUCAO_ATUAL"))
    except Exception as e:  # noqa: BLE001 — sem a API, não bloqueia: sincroniza como antes
        rodar, motivo = True, f"não consegui consultar as execuções anteriores ({type(e).__name__}: {e})"
    else:
        rodar, motivo = decidir(evento, datetime.now(timezone.utc), ultima, intervalo)
    print(("Sincronizar: " if rodar else "Pular: ") + motivo, file=sys.stderr)
    print(f"rodar={'true' if rodar else 'false'}")


if __name__ == "__main__":
    main()
