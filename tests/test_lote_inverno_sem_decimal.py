"""Inverno: lote digitado como número na planilha (226001) não pode virar
"226001.0". Caso real: IL CAPO 226001/226002/226003 (aba TRIGO), que ficavam
sem vínculo com o Beneficiamento (INV2626_TRIGO_226001). Sufixos reais do
código são preservados e a SOJA não muda."""
import io
import sys
from pathlib import Path

import openpyxl
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402
import benef_inverno as bi  # noqa: E402
import central_lotes as cl  # noqa: E402
import seedmax_dados as store  # noqa: E402


class _PlanilhaEmMemoria(io.BytesIO):
    """Planilha entregue ao robô SEM salvar: salvar um .xlsx com openpyxl grava
    1000.0 como "1000" e o decimal some. A planilha real chega com o número
    como float (226001.0 no Firestore), e é isso que estes testes reproduzem."""
    def __init__(self, wb):
        super().__init__()
        self.wb = wb


def _buf(abas):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for nome, cab, linhas in abas:
        ws = wb.create_sheet(nome)
        ws.append(cab)
        for l in linhas:
            ws.append(l)
    return _PlanilhaEmMemoria(wb)


@pytest.fixture(autouse=True)
def _ler_planilha_em_memoria(monkeypatch):
    original = a.openpyxl.load_workbook
    monkeypatch.setattr(a.openpyxl, "load_workbook",
                        lambda buf, *x, **k: buf.wb if isinstance(buf, _PlanilhaEmMemoria) else original(buf, *x, **k))


CAB_TRIGO = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "EMBALAGEM", "QUANT.", "PESO LOTE", "UMIDADE", "PMS"]


def _trigo(linhas):
    return a.parse_inverno_lotes(_buf([("TRIGO", CAB_TRIGO, linhas)]))


def test_lote_numerico_da_planilha_fica_sem_ponto_zero():
    out = _trigo([
        ["15/12/2026", "IL CAPO", "GE", 226001.0, 1000.0, 20, None, 13.9, 34.3],
        ["15/12/2026", "IL CAPO", "GE", 226002.0, 1000, 20, None, 14.1, 32.7],   # openpyxl devolve float
        ["15/12/2026", "IL CAPO", "GE", 226003.0, 1000.0, 6, None, 14.3, 30.0],
    ])
    assert [l["lote"] for l in out] == ["226001", "226002", "226003"]
    # resultados do laboratório continuam iguais
    assert out[0]["analises"]["UMIDADE"] == 13.9 and out[0]["analises"]["PMS"] == 34.3
    store.aplicar_lot_ids(out, store.SAFRA_INVERNO)
    assert [l["lotId"] for l in out] == ["INV2626_226001", "INV2626_226002", "INV2626_226003"]


def test_sufixos_reais_e_texto_sao_preservados():
    out = _trigo([
        ["15/12/2026", "CV", "S1", "27T90", None, 1, None, None, None],
        ["15/12/2026", "CV", "S1", "226001A", None, 1, None, None, None],
        ["15/12/2026", "CV", "S1", 226001.5, None, 1, None, None, None],
        ["15/12/2026", "CV", "S1", " 226004 ", None, 1, None, None, None],
        ["15/12/2026", "CV", "S1", "226005-1", None, 1, None, None, None],
        ["15/12/2026", "CV", "S1", None, None, 1, None, None, None],
    ])
    assert [l["lote"] for l in out] == ["27T90", "226001A", "226001.5", "226004", "226005-1", None]


def test_prestacao_de_servico_com_lote_numerico():
    cab = ["DATA", "CULTURA", "CULTIVAR", "CATEGORIA", "LOTE", "QUANT.", "kg do lote", "OFICIAL GERMINAÇÃO"]
    out = a.juntar_servico_inverno(_buf([("PGW", cab, [
        ["18/11/2026", "Trigo", "CV", "S2", 226010.0, 10, 10000, 95],
        ["18/11/2026", "Aveia Branca", "IMPACTA", "S2", "PGWS226002A", 25, 15000, 97],
    ])]), [])
    assert [l["lote"] for l in out] == ["226010", "PGWS226002A"]
    assert [l["germinacao"] for l in out] == [95, 97]


def test_codigo_da_celula():
    f = a._codigo_lote_celula
    assert (f(226001.0), f(226001), f("226001"), f("226001.0"), f(226001.5), f("  "), f(None)) == \
        ("226001", "226001", "226001", "226001.0", "226001.5", None, None)


def test_mesmo_id_do_beneficiamento():
    # o Beneficiamento (sincronizador) já gravava 226001; a Central casa os dois
    assert bi._txt(226001.0) == "226001"
    assert bi.montar_lot_id("Trigo", "226001") == "INV2626_TRIGO_226001"
    assert cl.montar_id_lote("INV2626", "Trigo", "226001") == "INV2626_TRIGO_226001"
    # regra compartilhada com TSI/RASTREL não muda
    assert cl.montar_id_lote("INV2626", "Trigo", "226001.0") == "INV2626_TRIGO_226001-0"


def test_codigo_inverno_preserva_sufixos_reais():
    c = cl.codigo_lote_inverno
    assert c("226001.0") == "226001"
    for real in ("226001", "226001A", "226001.5", "226001.00", "27T90.0", "PGWS226002B", "226005-1", ""):
        assert c(real) == real


def test_soja_nao_muda():
    assert cl.montar_id_lote("SOJA2526", "Soja", "226001.0") == "SOJA2526_226001-0"
    a_ = {"hash": "s", "presente": True, "lotCode": "226001.0", "crop": "SOJA2526"}
    assert cl.identidade_documento("SOJA2526_226001-0", a_) == "SOJA2526_226001-0"
    assert cl.montar_id_lote("SOJA2526", "Soja", "26S133C") == "SOJA2526_26S133C"
    assert cl.montar_id_lote(None, None, "10028") == "SOJA2526_10028"


def test_documento_antigo_da_central_fica_substituido_sem_apagar():
    docs = {"INV2626_TRIGO_226001": {"hash": "novo"}}
    atuais = {"INV2626_TRIGO_226001-0": {"hash": "velho", "presente": True, "lotCode": "226001.0",
                                         "crop": "INV2626", "cultura": "Trigo"},
              "SOJA2526_10028": {"hash": "s", "presente": True, "lotCode": "10028", "crop": "SOJA2526"}}
    p = cl.planejar_gravacao({**docs, "SOJA2526_10028": {"hash": "s"}}, atuais, "agora")
    assert p["marcar"]["INV2626_TRIGO_226001-0"] == {"presente": False, "substituidoPor": "INV2626_TRIGO_226001",
                                                     "mescladoEm": "agora"}
    assert "INV2626_TRIGO_226001" in p["gravar"]
    assert "SOJA2526_10028" not in p["marcar"] and p["perdidos"] == []


def test_central_le_dado_antigo_com_ponto_zero_no_lote_certo():
    # LOTS_INVERNO como está hoje no Firestore (antes da próxima rodada do robô)
    dados = {"LOTS_INVERNO": [{"cultura": "Trigo", "cultivar": "IL CAPO", "categoria": "GE", "lote": "226001.0",
                               "kg": 20.0, "analises": {"UMIDADE": 13.9}, "lotId": "INV2626_226001-0"}]}
    out = cl.resumir_qualidade(dados)
    assert list(out) == ["INV2626_TRIGO_226001"]
    r = out["INV2626_TRIGO_226001"]
    assert r["lotCode"] == "226001" and r["codigoOriginal"] == "226001.0" and r["cultivar"] == "IL CAPO"


# ---- embalagem: mesma regra (1000 digitado como número não vira "1000.0")

def test_embalagem_numerica_fica_sem_ponto_zero():
    out = _trigo([
        ["15/12/2026", "IL CAPO", "GE", 226001.0, 1000.0, 20, None, None, None],
        ["15/12/2026", "CV", "S1", "27T90", 700.0, 1, None, None, None],
        ["15/12/2026", "CV", "S1", "27T91", "BB1000", 1, None, None, None],
        ["15/12/2026", "CV", "S1", "27T92", 22.5, 1, None, None, None],
        ["15/12/2026", "CV", "S1", "27T93", " 600 KG ", 1, None, None, None],
        ["15/12/2026", "CV", "S1", "27T94", None, 1, None, None, None],
    ])
    assert [l["embalagem"] for l in out] == ["1000", "700", "BB1000", "22.5", "600 KG", None]
    assert [l["kg"] for l in out] == [20, 1, 1, 1, 1, 1]   # peso e quantidade não mudam


def test_embalagem_prestacao_de_servico():
    cab = ["DATA", "CULTURA", "CULTIVAR", "CATEGORIA", "LOTE", "EMBALAGEM", "QUANT.", "kg do lote"]
    out = a.juntar_servico_inverno(_buf([("PGW", cab, [
        ["18/11/2026", "Aveia Branca", "IMPACTA", "S2", "PGWS226002", 600.0, 25, 15000],
        ["18/11/2026", "Aveia Branca", "IMPACTA", "S2", "PGWS226002A", "BB800", 25, 15000],
    ])]), [])
    assert [l["embalagem"] for l in out] == ["600", "BB800"]
