"""Aba REANÁLISE 25 do Inverno: todas as linhas já são reanálises.

Vira conjunto próprio (REANALISES_INVERNO), sem misturar com as análises
oficiais. Aba ausente → None = conjunto publicado preservado.
"""
import io
import sys
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402

CAB = ["DATA", "CULTURA", "CULTIVAR", "CATEGORIA", "LOTE", "EMBALAGEM", "QUANT.", "PESO LOTE",
       "OFICIAL GERMINAÇÃO", "OFICIAL VIGOR", "PUREZA", "PMS", "OBSERVAÇÃO", "UBS"]


def _buf(abas):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for nome, linhas, cab in abas:
        ws = wb.create_sheet(nome)
        ws.append(cab or CAB)
        for l in linhas:
            ws.append(l)
    b = io.BytesIO(); wb.save(b); b.seek(0)
    return b


REAN = [
    ["20/12/2026", "Aveia Branca", "IPR ESMERALDA", "S1", "27AB10", "BB700", 20, 14000,
     91, 83, 98.6, 31.4, "reanalisado", "SCV"],
    ["21/12/2026", None, "TBIO CALIBRE", "S2", "27TR99", None, None, None,
     87, None, None, None, None, None],
    [None, None, None, None, None, None, None, None, None, None, None, None, None, None],
]
LOTS = [{"cultura": "Trigo", "cultivar": "TBIO CALIBRE"}]


def test_aba_reanalise_25_todas_as_linhas_sao_reanalises():
    out = a.parse_inverno_reanalises(_buf([("REANÁLISE 25", REAN, None)]), LOTS)
    assert [r["lote"] for r in out] == ["27AB10", "27TR99"]      # linha vazia fora
    r = out[0]
    assert r["fonte"] == "REANÁLISE 25"
    assert (r["cultura"], r["cultivar"], r["categoria"]) == ("Aveia Branca", "IPR ESMERALDA", "S1")
    assert (r["germinacao"], r["vigor"], r["pureza"]) == (91, 83, 98.6)
    assert (r["data"], r["kg"], r["bags"], r["ubs"], r["observacao"]) == ("20/12/2026", 14000, 20, "SCV", "reanalisado")
    assert r["analises"]["PMS"] == 31.4                          # demais colunas preservadas
    # cultura inferida pelo cultivar; ausência continua ausência, nunca zero
    assert out[1]["cultura"] == "Trigo"
    assert out[1]["vigor"] is None and out[1]["pureza"] is None and out[1]["kg"] is None


def test_nome_da_aba_tolera_acento_caixa_e_espaco():
    for nome in ("REANALISE 25", " reanálise 25 ", "Reanálise  25"):
        out = a.parse_inverno_reanalises(_buf([(nome, REAN, None)]), LOTS)
        assert out is not None and len(out) == 2, nome


def test_sem_aba_reanalise_preserva_o_conjunto_publicado():
    assert a.parse_inverno_reanalises(_buf([("TRIGO", [], None)]), LOTS) is None


def test_cabecalhos_alternativos_e_data_da_reanalise():
    cab = ["DATA REANÁLISE", "CULTIVAR", "CAT.", "LOTE DE ORIGEM", "GERMINAÇÃO UCS",
           "VIGOR UCS %", "PUREZA %", "EMPRESA", "LOCALIZAÇÃO", "STATUS"]
    linhas = [["22/12/2026", "BRS CAUE", "C2", "PGW01", 86, 80, 97.9, "PGW", "A4B14", "Aprovado"]]
    out = a.parse_inverno_reanalises(_buf([("REANÁLISE 25", linhas, cab)]), [])
    r = out[0]
    assert (r["lote"], r["categoria"], r["data"]) == ("PGW01", "C2", "22/12/2026")
    assert (r["germinacao"], r["vigor"], r["pureza"]) == (86, 80, 97.9)
    assert (r["empresa"], r["localizacao"], r["status"]) == ("PGW", "A4B14", "Aprovado")  # status da própria aba
