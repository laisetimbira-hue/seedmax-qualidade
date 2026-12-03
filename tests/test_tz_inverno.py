"""Inverno › Lotes Detalhados: o resultado de TETRAZOLIO VIABILIDADE da planilha
de análises entra no lote certo, sem recálculo e sem mexer na aprovação."""
import io
import sys
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402

CAB = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "PESO LOTE", "OFICIAL GERMINAÇÃO",
       "OFICIAL VIGOR", "TETRAZOLIO VIABILIDADE", "PMS", "PH"]


def _buf(linhas):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "TRIGO"
    ws.append(CAB)
    for l in linhas:
        ws.append(l)
    b = io.BytesIO(); wb.save(b); b.seek(0)
    return b


def test_tz_viabilidade_vai_para_o_lote_certo_sem_recalculo():
    out = a.parse_inverno_lotes(_buf([
        ["01/10/2026", "CV A", "S2", "26T001", 1000, 95, 88, 91, 38.2, 78.5],
        ["02/10/2026", "CV B", "S2", "26T002", 2000, 85, 80, None, 35.0, 77.0],
        ["03/10/2026", "CV C", "C1", "26T003", 3000, 92, None, 87.5, None, None],
    ]))
    por_lote = {l["lote"]: l for l in out}
    assert por_lote["26T001"]["analises"]["TETRAZOLIO VIABILIDADE"] == 91
    assert "TETRAZOLIO VIABILIDADE" not in por_lote["26T002"]["analises"]   # sem resultado
    assert por_lote["26T003"]["analises"]["TETRAZOLIO VIABILIDADE"] == 87.5
    # critério de aprovação continua só pela germinação oficial (>= 90)
    assert [por_lote[k]["status"] for k in ("26T001", "26T002", "26T003")] == ["Aprovado", "Reprovado", "Aprovado"]
    # demais análises preservadas
    assert por_lote["26T001"]["analises"]["OFICIAL VIGOR"] == 88
    assert por_lote["26T001"]["analises"]["PMS"] == 38.2 and por_lote["26T001"]["analises"]["PH"] == 78.5
