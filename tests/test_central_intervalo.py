"""Central de Lotes: intervalo mínimo entre leituras completas (sem rede, sem Firebase).
Rodar: python -m pytest tests/test_central_intervalo.py -q"""
import io
import json
import os
import sys
from contextlib import redirect_stdout, redirect_stderr
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import central_intervalo as ci  # noqa: E402

AGORA = datetime(2026, 12, 9, 18, 0, tzinfo=timezone.utc)
iso = lambda min_atras: (AGORA - timedelta(minutes=min_atras)).isoformat().replace("+00:00", "Z")  # noqa: E731


def jobs(*pares):
    return [{"name": n, "conclusion": c, "started_at": t} for n, c, t in pares]


def test_decisao():
    assert ci.decidir("workflow_dispatch", AGORA, AGORA, 60)[0] is True          # manual sempre
    assert ci.decidir("workflow_run", AGORA, None, 60)[0] is True                # nunca rodou
    assert ci.decidir("workflow_run", AGORA, AGORA - timedelta(minutes=20), 60) == (
        False, "última leitura há 20 min; próxima depois de 60 min (poupa a cota de leituras do Firestore) — nada lido nem gravado")
    assert ci.decidir("schedule", AGORA, AGORA - timedelta(minutes=58), 60)[0] is True   # tolerância de 3 min
    assert ci.decidir("schedule", AGORA, AGORA - timedelta(minutes=56), 60)[0] is False
    assert ci.decidir("workflow_run", AGORA, AGORA - timedelta(minutes=1), 0)[0] is True  # 0 desliga


def test_intervalo_da_variavel():
    assert ci.intervalo_min("") == 60 and ci.intervalo_min(None) == 60 and ci.intervalo_min("abc") == 60
    assert ci.intervalo_min(" 90 ") == 90 and ci.intervalo_min("0") == 0 and ci.intervalo_min("-5") == 60


def test_ultima_tentativa_ignora_puladas_e_a_execucao_atual_e_conta_falhas():
    execs = [{"id": 5}, {"id": 4}, {"id": 3}, {"id": 2}]
    J = {
        5: jobs(("decidir", "success", iso(0)), ("sincronizar", "success", iso(0))),     # a atual
        4: jobs(("decidir", "success", iso(10)), ("sincronizar", "skipped", None)),      # pulada
        3: jobs(("decidir", "success", iso(30)), ("sincronizar", "failure", iso(30))),   # 429: também gastou leituras
        2: jobs(("sincronizar", "success", iso(90))),
    }
    chamadas = []
    def jobs_de(i):
        chamadas.append(i)
        return J[i]
    assert ci.ultima_tentativa(execs, jobs_de, execucao_atual=5) == AGORA - timedelta(minutes=30)
    assert chamadas == [4, 3]                                     # para na primeira tentativa
    assert ci.ultima_tentativa([], jobs_de) is None
    assert ci.ultima_tentativa([{"id": 4}], jobs_de) is None      # só puladas → sincroniza


def test_main_api_fora_do_ar_sincroniza(monkeypatch):
    monkeypatch.setenv("EVENTO", "workflow_run")
    monkeypatch.setenv("REPOSITORIO", "x/y"); monkeypatch.setenv("GH_TOKEN", "t")
    monkeypatch.setattr(ci, "_api", lambda *a: (_ for _ in ()).throw(OSError("sem rede")))
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        ci.main()
    assert out.getvalue() == "rodar=true\n" and "não consegui consultar" in err.getvalue()


def test_main_pula_dentro_do_intervalo(monkeypatch):
    monkeypatch.setenv("EVENTO", "workflow_run"); monkeypatch.setenv("EXECUCAO_ATUAL", "9")
    monkeypatch.setenv("REPOSITORIO", "x/y"); monkeypatch.setenv("GH_TOKEN", "t"); monkeypatch.setenv("CENTRAL_INTERVALO_MIN", "60")
    recente = (datetime.now(timezone.utc) - timedelta(minutes=12)).isoformat()
    resp = {"/repos/x/y/actions/workflows/central-lotes.yml/runs?status=completed&per_page=20": {"workflow_runs": [{"id": 8}]},
            "/repos/x/y/actions/runs/8/jobs": {"jobs": jobs(("sincronizar", "success", recente))}}
    monkeypatch.setattr(ci, "_api", lambda caminho, token: json.loads(json.dumps(resp[caminho])))
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        ci.main()
    assert out.getvalue() == "rodar=false\n" and "Pular: última leitura há 12 min" in err.getvalue()
