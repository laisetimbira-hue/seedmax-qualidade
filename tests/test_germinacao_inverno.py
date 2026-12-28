"""Inverno: a germinação da PGW (e AMBEV) é lida por qualquer nome de coluna de
germinação, oficial primeiro, sem confundir com vigor (ROLO DE PAPEL E.A.) nem
tetrazólio. Produção própria e soja não mudam."""
import io
import sys
from pathlib import Path

import openpyxl
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402


def _buf(nome, cab, linhas):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = nome
    ws.append(cab)
    for l in linhas:
        ws.append(l)
    b = io.BytesIO(); wb.save(b); b.seek(0)
    return b


@pytest.mark.parametrize("nome", [
    "OFICIAL GERMINAÇÃO", "GERMINAÇÃO UCS %", "GERMINAÇÃO SCV %", "GER. ROLO DE PAPEL",
    "OFICIAL GER. ROLO DE PAPEL", "  ger rolo de papel ", "Germinacao", "OFICIAL AMBEV", " oficial  ambev "])
def test_reconhece_germinacao(nome):
    assert a._eh_germinacao_inverno(nome)


@pytest.mark.parametrize("nome", [
    "ROLO DE PAPEL E.A.", "OFICIAL ROLO DE PAPEL E.A.", "OFICIAL VIGOR", "VIGOR SCV %",
    "TETRAZOLIO VIABILIDADE", "TZ VIGOR (1-3)", "TETRAZOLIO GERMINACAO", "PUREZA", "GERAL", "O.C AMBEV"])
def test_nao_confunde_com_vigor_tz_ou_outras(nome):
    assert not a._eh_germinacao_inverno(nome)


# cabeçalho no formato da aba PGW, com germinação em "GER. ROLO DE PAPEL" e vigor em "ROLO DE PAPEL E.A."
CAB_PGW = ["DATA", "CULTURA", "CULTIVAR", "CATEGORIA", "TETRAZOLIO VIABILIDADE", "PUREZA",
           "GER. ROLO DE PAPEL", "ROLO DE PAPEL E.A.", "LOTE", "QUANT.", "kg do lote"]


def test_pgw_germinacao_em_ger_rolo_de_papel_vai_para_o_campo():
    out = a.juntar_servico_inverno(_buf("PGW", CAB_PGW, [
        ["18/11/2026", "AVEIA BRANCA", "IMPACTA", "S2", 99, 99.8, 92, 99, "PG01", 25, 15000],
        ["18/11/2026", "AVEIA BRANCA", "IMPACTA", "S2", 98, 99.4, None, 96, "PG02", 25, 15000],
    ]), [])
    p1, p2 = out
    assert p1["germinacao"] == 92 and p1["status"] == "Aprovado"
    assert p1["analises"]["GER. ROLO DE PAPEL"] == 92            # preservado também em analises
    assert p1["analises"]["ROLO DE PAPEL E.A."] == 99            # vigor continua vigor
    assert p1["analises"]["TETRAZOLIO VIABILIDADE"] == 99
    # sem germinação lançada: continua pendente; o E.A. e o TZ nunca viram germinação
    assert p2["germinacao"] is None and p2["status"] is None


def test_pgw_prioriza_oficial_e_usa_outra_coluna_so_sem_oficial():
    cab = ["CULTURA", "CULTIVAR", "LOTE", "GERMINAÇÃO SCV %", "OFICIAL GERMINAÇÃO", "kg do lote"]
    out = a.juntar_servico_inverno(_buf("PGW", cab, [
        ["Aveia Branca", "CV", "PG01", 85, 93, 1000],
        ["Aveia Branca", "CV", "PG02", 87, None, 1000],
        ["Aveia Branca", "CV", "PG03", None, "em análise", 1000],
    ]), [])
    assert [l["germinacao"] for l in out] == [93, 87, None]


def test_producao_propria_mantem_a_mesma_germinacao():
    cab = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "PESO LOTE", "GER. ROLO DE PAPEL", "ROLO DE PAPEL E.A."]
    out = a.parse_inverno_lotes(_buf("AVEIA BRANCA", cab, [["01/11/2026", "PGA0155", "S2", "27AB01", 1000, 94, 93]]))
    assert out[0]["germinacao"] == 94 and out[0]["status"] == "Aprovado"
    assert out[0]["analises"]["ROLO DE PAPEL E.A."] == 93
    assert out[0]["analises"]["GER. ROLO DE PAPEL"] == 94
