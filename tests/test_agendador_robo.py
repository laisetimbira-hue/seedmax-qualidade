"""Disparo do robô pelo Cloud Scheduler: script, agenda e workflow coerentes (sem rede)."""
import pathlib, re, subprocess

RAIZ = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = RAIZ / 'scripts/agendador/configurar_cloud_scheduler.sh'
WF = (RAIZ / '.github/workflows/atualizar-dados.yml').read_text(encoding='utf8')
SH = SCRIPT.read_text(encoding='utf8')


def _horarios_cron_utc():
    m = re.search(r"cron: '([\d,]+) (\d+)-(\d+) \* \* 1-5'", WF)
    mins = [int(x) for x in m.group(1).split(',')]
    return {(h, mi) for h in range(int(m.group(2)), int(m.group(3)) + 1) for mi in mins}


def test_agenda_do_scheduler_cobre_a_mesma_janela_do_cron():
    assert "AGENDA='*/15 6-20 * * 1-5'" in SH and "FUSO='America/Sao_Paulo'" in SH
    sched = {(h, mi) for h in range(6, 21) for mi in (0, 15, 30, 45)}        # Brasília (UTC-3, sem horário de verão)
    cron = {((h - 3), mi) for h, mi in _horarios_cron_utc()}
    assert len(sched) == len(cron) == 60                                        # 60 rodadas por dia útil
    assert {h for h, _ in sched} == {h for h, _ in cron}                        # mesmas horas (06h–20h)


def test_workflow_aceita_a_origem_e_mantem_cron_de_reserva():
    assert 'workflow_dispatch:' in WF and re.search(r"origem:\n\s+description:", WF)
    assert "default: 'manual'" in WF
    assert "cron: '8,23,38,53 9-23 * * 1-5'" in WF                              # reserva
    assert 'group: atualizar-dados' in WF and 'cancel-in-progress: false' in WF
    assert 'run-name:' in WF
    assert '"inputs":{"origem":"cloud-scheduler"}' in SH                        # entrada declarada no workflow
    assert '"ref":"main"' in SH
    assert SH.count('actions/workflows/${WORKFLOW}/dispatches') == 1
    assert 'WORKFLOW="atualizar-dados.yml"' in SH


def test_token_nunca_no_repositorio_nem_em_argumento():
    assert 'read -rsp' in SH                                                    # lido do teclado, sem eco
    assert not re.search(r'gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}', SH)
    assert 'unset TOKEN' in SH
    assert '--update-headers' in SH and '--headers' in SH


def test_simular_nao_cria_nada_e_sintaxe_valida():
    subprocess.run(['bash', '-n', str(SCRIPT)], check=True)
    r = subprocess.run(['bash', str(SCRIPT), '--simular'], capture_output=True, text=True, check=True)
    assert 'Nada foi criado (simulação).' in r.stdout
    assert 'seedmax-4c755' in r.stdout and 'southamerica-east1' in r.stdout
    r = subprocess.run(['bash', str(SCRIPT), '--xyz'], capture_output=True, text=True)
    assert r.returncode == 2
