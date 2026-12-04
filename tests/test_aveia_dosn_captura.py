"""Aveia branca: o robô guarda PUREZA (%), OUTRAS ESPÉCIES e OUTRAS CULTIVARES (contagens),
classes de outras sementes e massa da amostra como estão na planilha — sem converter
contagem em percentual e sem mudar o status (critério interno: germinação >= 90%)."""
import io
import sys
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402

CAB = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "PESO LOTE", "OFICIAL GERMINAÇÃO",
       "PUREZA", "OUTRAS ESPÉCIES", "OUTRAS CULTIVARES", "MASSA (g)",
       "SEMENTES SILVESTRES", "NOCIVA PROIBIDA", "Nº AMOSTRA"]


def _buf(linhas, pct_pureza=False, pct_contagem=False):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "AVEIA BRANCA"
    ws.append(CAB)
    for l in linhas:
        ws.append(l)
        if pct_pureza:
            ws.cell(ws.max_row, 7).number_format = "0.0%"
        if pct_contagem:
            ws.cell(ws.max_row, 8).number_format = "0%"
    b = io.BytesIO(); wb.save(b); b.seek(0)
    return b


def test_captura_pureza_contagens_e_massa_sem_converter():
    out = a.parse_inverno_lotes(_buf([
        ["01/10/2026", "URS CORONA", "C2", "26A001", 20000, 92, 98.4, 2, 0, 1000, 1, 0, "AM-77"],
        ["02/10/2026", "URS CORONA", "S2", "26A002", 20000, 85, 97.2, 0, 3, 1005, None, None, "AM-78"],
    ]))
    l1, l2 = out
    assert l1["cultura"] == "Aveia Branca"
    assert l1["analises"]["PUREZA"] == 98.4
    assert l1["analises"]["OUTRAS ESPÉCIES"] == 2          # contagem, como lançada
    assert l1["analises"]["OUTRAS CULTIVARES"] == 0
    assert l1["analises"]["MASSA (g)"] == 1000                 # coluna real da planilha
    assert l1["analises"]["SEMENTES SILVESTRES"] == 1
    assert l1["analises"]["NOCIVA PROIBIDA"] == 0
    assert "Nº AMOSTRA" not in l1["analises"]                # identificação não é análise
    assert l2["analises"]["OUTRAS CULTIVARES"] == 3
    assert l2["analises"]["MASSA (g)"] == 1005
    # status continua só pela germinação oficial (critério interno)
    assert [l1["status"], l2["status"]] == ["Aprovado", "Reprovado"]
    assert "analises_pct" not in l1


def test_pureza_formatada_como_percentual_marca_sem_alterar_valor_e_contagem_nunca():
    out = a.parse_inverno_lotes(_buf([
        ["01/10/2026", "URS CORONA", "C1", "26A003", 20000, 95, 0.984, 1, 0, 1000, None, None, None],
    ], pct_pureza=True, pct_contagem=True))
    l = out[0]
    assert l["analises"]["PUREZA"] == 0.984                  # valor gravado não muda
    assert l["analises_pct"] == ["PUREZA"]                    # só a pureza é marcada
    assert l["analises"]["OUTRAS ESPÉCIES"] == 1


def test_tz_continua_marcado_como_antes():
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "TRIGO"
    ws.append(["CULTIVAR", "LOTE", "OFICIAL GERMINAÇÃO", "TETRAZOLIO VIABILIDADE", "MATERIAL INERTE"])
    ws.append(["CV", "T1", 95, 0.91, 0.2]); ws.cell(2, 4).number_format = "0%"; ws.cell(2, 5).number_format = "0.0%"
    b = io.BytesIO(); wb.save(b); b.seek(0)
    l = a.parse_inverno_lotes(b)[0]
    assert l["analises_pct"] == ["TETRAZOLIO VIABILIDADE"]   # material inerte não é pureza


def test_peso_da_amostra_tambem_e_capturado():
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "AVEIA BRANCA"
    ws.append(["CULTIVAR", "LOTE", "OFICIAL GERMINAÇÃO", "PESO DA AMOSTRA (g)"])
    ws.append(["CV", "A1", 95, 1000])
    b = io.BytesIO(); wb.save(b); b.seek(0)
    assert a.parse_inverno_lotes(b)[0]["analises"]["PESO DA AMOSTRA (g)"] == 1000


def test_observacao_dos_lotes_proprios_e_gravada_como_esta():
    """A identificação das espécies da DOSN vem na OBSERVAÇÃO; o texto vai sem alteração
    e não muda contagens nem status."""
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "AVEIA BRANCA"
    ws.append(["CULTIVAR", "CATEGORIA", "LOTE", "OFICIAL GERMINAÇÃO", "OUTRAS ESPECIES", "Massa (g)", "OBSERVAÇÃO"])
    ws.append(["PGA0155", "S2", "27AB04", None, 0, 1000, "9 semente nociva "])
    ws.append(["PGA0155", "S2", "27AB05", 93, 1, 1000, "9 semente nociva + 1 outra semente"])
    ws.append(["PGA0155", "S2", "27AB06", None, 5, 1000, None])
    b = io.BytesIO(); wb.save(b); b.seek(0)
    l4, l5, l6 = a.parse_inverno_lotes(b)
    assert l4["observacao"] == "9 semente nociva"                    # só o espaço das pontas sai
    assert l5["observacao"] == "9 semente nociva + 1 outra semente"
    assert l6["observacao"] is None
    assert l4["analises"]["OUTRAS ESPECIES"] == 0 and l5["analises"]["OUTRAS ESPECIES"] == 1
    assert "OBSERVAÇÃO" not in l4["analises"]
    assert [l4["status"], l5["status"]] == [None, "Aprovado"]
