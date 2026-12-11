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


def _buf_pct(aba, cab, linhas, formato_tz):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = aba
    ws.append(cab)
    col = next(i for i, c in enumerate(cab, 1) if c.startswith("TETRAZ"))
    for l in linhas:
        ws.append(l)
        ws.cell(ws.max_row, col).number_format = formato_tz
    b = io.BytesIO(); wb.save(b); b.seek(0)
    return b


def test_tz_formatado_como_percentual_marca_a_coluna_sem_alterar_o_valor():
    out = a.parse_inverno_lotes(_buf_pct("TRIGO", CAB, [
        ["01/10/2026", "CV A", "S2", "26T001", 1000, 95, 88, 0.91, 38.2, 78.5],
        ["02/10/2026", "CV B", "S2", "26T002", 2000, 85, 80, None, 35.0, 77.0],
    ], "0%"))
    l1, l2 = out
    assert l1["analises"]["TETRAZOLIO VIABILIDADE"] == 0.91           # valor real preservado
    assert l1["analises_pct"] == ["TETRAZOLIO VIABILIDADE"]
    assert "analises_pct" not in l2                                     # sem resultado: nada marcado
    assert (l1["status"], l2["status"]) == ("Aprovado", "Reprovado")


def test_tz_de_0_a_100_nao_e_marcado():
    out = a.parse_inverno_lotes(_buf_pct("TRIGO", CAB, [
        ["01/10/2026", "CV A", "S2", "26T001", 1000, 95, 88, 91, 38.2, 78.5]], "General"))
    assert out[0]["analises"]["TETRAZOLIO VIABILIDADE"] == 91
    assert "analises_pct" not in out[0]


def test_prestacao_de_servico_tambem_marca_tz_percentual():
    cab = ["DATA", "CULTURA", "CULTIVAR", "LOTE", "OFICIAL GERMINAÇÃO", "TETRAZÓLIO VIABILIDADE"]
    buf = _buf_pct("PGW", cab, [["01/11/2026", "Trigo", "CV PGW", "PG01", 92, 0.875]], "0.0%")
    out = a.juntar_servico_inverno(buf, [])
    assert out[0]["analises"]["TETRAZÓLIO VIABILIDADE"] == 0.875        # cabeçalho com acento
    assert out[0]["analises_pct"] == ["TETRAZÓLIO VIABILIDADE"]


def test_vigor_formatado_como_percentual_e_marcado_sem_mudar_o_valor():
    cab = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "PESO LOTE", "OFICIAL GERMINAÇÃO",
           "OFICIAL VIGOR", "TZ VIGOR (1-3)"]
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "TRIGO"; ws.append(cab)
    ws.append(["01/10/2026", "CV A", "S2", "V1", 1000, 95, 0.88, 2])
    ws.append(["01/10/2026", "CV B", "S2", "V2", 1000, 95, 86, None])
    ws.append(["01/10/2026", "CV C", "S2", "V3", 1000, 95, None, None])
    ws.cell(2, 7).number_format = "0%"; ws.cell(2, 8).number_format = "0%"
    b = io.BytesIO(); wb.save(b); b.seek(0)
    por = {l["lote"]: l for l in a.parse_inverno_lotes(b)}
    assert por["V1"]["analises"]["OFICIAL VIGOR"] == 0.88          # valor original preservado
    assert por["V1"]["analises_pct"] == ["OFICIAL VIGOR"]          # TZ vigor (1-3) nunca é %
    assert por["V2"]["analises"]["OFICIAL VIGOR"] == 86 and "analises_pct" not in por["V2"]
    assert "OFICIAL VIGOR" not in por["V3"]["analises"] and "analises_pct" not in por["V3"]   # ausente, não zero


def test_rolo_de_papel_ea_e_capturado_como_vigor_sem_misturar_germinacao_ou_tz():
    cab = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "PESO LOTE", "OFICIAL GERMINAÇÃO",
           "GER. ROLO DE PAPEL", "ROLO DE PAPEL E.A.", "OFICIAL ROLO DE PAPEL E.A.", "TZ VIGOR (1-3)",
           "TETRAZOLIO VIABILIDADE"]
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "AVEIA BRANCA"; ws.append(cab)
    ws.append(["01/10/2026", "CV A", "S2", "E1", 1000, 95, 93, 87, None, 2, 99])
    ws.append(["01/10/2026", "CV B", "S2", "E2", 1000, 95, None, 0.84, 0.9, None, None])
    ws.append(["01/10/2026", "CV C", "S2", "E3", 1000, 95, None, None, None, None, None])
    ws.cell(3, 8).number_format = "0%"; ws.cell(3, 9).number_format = "0.0%"
    b = io.BytesIO(); wb.save(b); b.seek(0)
    por = {l["lote"]: l for l in a.parse_inverno_lotes(b)}
    e1, e2, e3 = por["E1"], por["E2"], por["E3"]
    assert e1["analises"]["ROLO DE PAPEL E.A."] == 87
    assert not a._eh_vigor_inverno("GER. ROLO DE PAPEL")          # germinação não entra como vigor...
    assert e1["analises"]["GER. ROLO DE PAPEL"] == 93             # ...mas é preservada como germinação
    assert e1["analises"]["TZ VIGOR (1-3)"] == 2                  # TZ vigor preservado como análise própria
    assert not a._eh_vigor_inverno("TZ VIGOR (1-3)")              # ...mas nunca como vigor nem como %
    assert e1["analises"]["TETRAZOLIO VIABILIDADE"] == 99 and e1["germinacao"] == 95
    assert "analises_pct" not in e1
    assert e2["analises"]["ROLO DE PAPEL E.A."] == 0.84 and e2["analises"]["OFICIAL ROLO DE PAPEL E.A."] == 0.9
    assert sorted(e2["analises_pct"]) == ["OFICIAL ROLO DE PAPEL E.A.", "ROLO DE PAPEL E.A."]
    assert not any("E.A." in k for k in e3["analises"])           # ausente, não zero


def test_nome_de_coluna_de_vigor():
    sim = ["ROLO DE PAPEL E.A.", "OFICIAL ROLO DE PAPEL E.A.", "ENVELHECIMENTO ACELERADO", "VIGOR EA",
           "VIGOR", "         OFICIAL VIGOR", "VIGOR SCV %", "VIGOR UCS"]
    nao = ["GER. ROLO DE PAPEL", "OFICIAL GER. ROLO DE PAPEL", "OFICIAL GERMINAÇÃO", "TZ VIGOR (1-3)",
           "TETRAZOLIO VIGOR", "TETRAZOLIO VIABILIDADE", "PESO HECTOLITRICO", "MATERIAL INERTE", "DATA"]
    assert all(a._eh_vigor_inverno(n) for n in sim)
    assert not any(a._eh_vigor_inverno(n) for n in nao)
