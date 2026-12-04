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


# ---- configuração com um gcloud falso (sem rede, sem Google Cloud) ----
import json, os, stat

TOKEN_OK = 'github_pat_' + 'A1b2C3d4E5' * 8 + 'Zz'          # 93 caracteres, formato de token fine-grained (fictício)


def _rodar(tmp_path, entrada, args=(), job_existe=True, header=None):
    """Roda o script com um gcloud falso que registra cada chamada; devolve (proc, chamadas)."""
    reg = tmp_path / 'chamadas.jsonl'
    job = {'name': 'projects/p/locations/l/jobs/seedmax-robo-atualizar-dados', 'state': 'PAUSED',
           'schedule': '*/15 6-20 * * 1-5', 'timeZone': 'America/Sao_Paulo',
           'httpTarget': {'headers': {'Authorization': header or 'Bearer ' + TOKEN_OK}}}
    (tmp_path / 'job.json').write_text(json.dumps(job))
    falso = tmp_path / 'gcloud'
    falso.write_text(f'''#!/usr/bin/env python3
import json, sys
a = sys.argv[1:]
open({str(reg)!r}, 'a').write(json.dumps(a) + "\\n")
if a[:3] == ['scheduler', 'jobs', 'describe']:
    if not {job_existe!r}: sys.exit(1)
    j = json.load(open({str(tmp_path / 'job.json')!r}))
    print(json.dumps(j) if '--format=json' in a else j['name'])
elif a[:4] == ['scheduler', 'jobs', 'update', 'http']:
    j = json.load(open({str(tmp_path / 'job.json')!r}))
    v = a[a.index('--update-headers') + 1]
    k, val = v.split('=', 1); j['httpTarget']['headers'][k] = val
    json.dump(j, open({str(tmp_path / 'job.json')!r}, 'w'))
    if '--format=none' not in a: print(json.dumps(j))          # o gcloud real imprime o job inteiro
''')
    falso.chmod(falso.stat().st_mode | stat.S_IEXEC)
    env = dict(os.environ, PATH=f'{tmp_path}:{os.environ["PATH"]}')
    p = subprocess.run(['bash', str(SCRIPT), *args], input=entrada, capture_output=True, text=True, env=env)
    cham = [json.loads(l) for l in reg.read_text().splitlines()] if reg.exists() else []
    return p, cham, json.loads((tmp_path / 'job.json').read_text())


def test_token_colado_duas_vezes_e_recusado_sem_alterar_o_job(tmp_path):
    for colado in (TOKEN_OK + TOKEN_OK, TOKEN_OK + ' ' + TOKEN_OK, 'Bearer ' + TOKEN_OK + TOKEN_OK):
        p, cham, _ = _rodar(tmp_path, colado + '\n')
        assert p.returncode == 1
        assert 'Encontrei 2 tokens' in p.stderr
        assert not any(c[:3] == ['scheduler', 'jobs', 'update'] or c[:3] == ['scheduler', 'jobs', 'create'] for c in cham)
        assert TOKEN_OK not in p.stdout + p.stderr


def test_troca_so_o_authorization_do_job_existente_sem_exibir_o_token(tmp_path):
    duplicado = 'Bearer ' + TOKEN_OK + TOKEN_OK                                 # estado anterior com o token repetido
    p, cham, job = _rodar(tmp_path, '  Bearer ' + TOKEN_OK + '\r\n', header=duplicado)
    assert p.returncode == 0, p.stderr
    assert job['httpTarget']['headers']['Authorization'] == 'Bearer ' + TOKEN_OK   # um único token, um único "Bearer"
    assert TOKEN_OK[11:] not in p.stdout + p.stderr                                  # nenhum pedaço do token na saída
    assert 'tokens no cabeçalho: 1 | OK' in p.stdout and 'Bearer <token oculto>' in p.stdout
    upd = [c for c in cham if c[:4] == ['scheduler', 'jobs', 'update', 'http']]
    assert len(upd) == 1 and '--format=none' in upd[0]
    assert upd[0][upd[0].index('--update-headers') + 1].count('Authorization=') == 1
    # agenda, fuso, URI e corpo não são reenviados: o job mantém cron, fuso e estado
    assert not {'--schedule', '--time-zone', '--uri', '--message-body', '--headers'} & set(upd[0])
    assert job['schedule'] == '*/15 6-20 * * 1-5' and job['timeZone'] == 'America/Sao_Paulo' and job['state'] == 'PAUSED'
    assert not any(c[:3] == ['scheduler', 'jobs', 'create'] for c in cham)


def test_sem_job_existente_nao_cria_outro_sem_pedido_explicito(tmp_path):
    p, cham, _ = _rodar(tmp_path, TOKEN_OK + '\n', job_existe=False)
    assert p.returncode == 1 and 'Nada foi criado' in p.stderr
    assert not any(c[:3] in (['scheduler', 'jobs', 'create'], ['scheduler', 'jobs', 'update']) for c in cham)


def test_criar_com_job_existente_so_troca_o_token(tmp_path):
    p, cham, _ = _rodar(tmp_path, TOKEN_OK + '\n', args=('--criar',))
    assert p.returncode == 0 and 'já existe' in p.stdout
    assert not any(c[:3] == ['scheduler', 'jobs', 'create'] for c in cham)


def test_verificar_aponta_o_token_duplicado_sem_exibir(tmp_path):
    p, _, _ = _rodar(tmp_path, '', args=('--verificar',), header='Bearer ' + TOKEN_OK + TOKEN_OK)
    assert p.returncode == 1 and 'tokens no cabeçalho: 2 | PRECISA CORRIGIR' in p.stdout
    assert 'github_pat_' not in p.stdout + p.stderr


def test_formato_invalido_e_vazio_recusados(tmp_path):
    for colado, msg in (('\n', 'Sem token'), ('github_pat_curto\n', 'fora do formato'), ('ghp_' + 'x' * 36 + '!\n', 'fora do formato')):
        p, cham, _ = _rodar(tmp_path, colado)
        assert p.returncode == 1 and msg in p.stderr, (colado, p.stderr)
        assert not any(c[:3] == ['scheduler', 'jobs', 'update'] for c in cham)


def test_todo_comando_do_gcloud_que_devolve_o_job_e_silencioso():
    for linha in re.findall(r'gcloud scheduler jobs (?:create|update|pause|resume|delete)[^\n]*', SH):
        assert '--format=none' in linha, linha
