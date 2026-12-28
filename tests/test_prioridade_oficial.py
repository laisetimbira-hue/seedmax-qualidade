"""Qualidade: em cada parâmetro o resultado OFICIAL tem prioridade; sem ele, vale o
resultado não oficial disponível. Um parâmetro nunca é lido da coluna de outro,
nada é inventado (sem número → None) e todas as colunas continuam preservadas em
"analises". Regras de aprovação não mudam."""
import io
import sys
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402
import central_lotes as cl  # noqa: E402


def _buf(abas):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for nome, (cab, linhas) in abas.items():
        ws = wb.create_sheet(nome)
        ws.append(cab)
        for l in linhas:
            ws.append(l)
    b = io.BytesIO(); wb.save(b); b.seek(0)
    return b


# cabeçalho real da aba AVEIA BRANCA (planilha de 11/12/2026), com os espaços originais
CAB_AVEIA = ["DATA", "CULTIVAR", "CATEGORIA ", "UMIDADE", "     OFICIAL PMS", "TETRAZOLIO VIABILIDADE",
             "PH ", "PUREZA", "OUTRAS ESPECIES", "MATERIAL INERTE", "GER. ROLO DE PAPEL",
             "ROLO DE PAPEL E.A.", "       OFICIAL GERMINAÇÃO ", "         OFICIAL VIGOR", "LOTE"]


def _aveia(*linhas):
    return a.parse_inverno_lotes(_buf({"AVEIA BRANCA": (CAB_AVEIA, list(linhas))}))


def test_oficial_tem_prioridade_em_germinacao_e_vigor():
    # 27AB01 real: interno 94/93, oficial 80/75
    l, = _aveia(["01/12/2026", "PGA0155", "C1", 12, 23.7, 99, 50, 99.4, 0, 0.1, 94, 93, 80, 75, "27AB01"])
    assert l["germinacao"] == 80 and l["vigor"] == 75
    # dados originais preservados, inclusive os internos
    assert l["analises"]["GER. ROLO DE PAPEL"] == 94 and l["analises"]["ROLO DE PAPEL E.A."] == 93
    assert l["analises"]["OFICIAL GERMINAÇÃO"] == 80 and l["analises"]["OFICIAL VIGOR"] == 75


def test_sem_oficial_usa_o_resultado_disponivel():
    l, = _aveia(["01/12/2026", "IPR ESMERALDA", "C1", 12, 23.1, 99, 50, None, None, None, 64, 77, None, None, "27AB53"])
    assert l["germinacao"] == 64 and l["vigor"] == 77


def test_oficial_de_um_parametro_nao_substitui_outro():
    # só a germinação oficial chegou: o vigor continua o interno (nada se mistura)
    l, = _aveia(["01/12/2026", "PGA0155", "C1", 12, 23.7, 99, 50, 99.4, 0, 0.1, 94, 93, 80, None, "27AB01"])
    assert l["germinacao"] == 80 and l["vigor"] == 93


def test_sem_resultado_nenhum_fica_none_nunca_zero():
    l, = _aveia(["01/12/2026", "PGA0155", "C1", 12, 18.7, 97, 50, None, None, None, None, None, None, None, "27AB400"])
    assert l["germinacao"] is None and l["vigor"] is None


def test_tz_vigor_nao_entra_como_vigor():
    cab = ["CULTIVAR", "LOTE", "TZ VIGOR (1-3)", "ROLO DE PAPEL E.A."]
    l, = a.parse_inverno_lotes(_buf({"TRIGO": (cab, [["TBIO BLANC", "27T66", 2, 64]])}))
    assert l["vigor"] == 64


def test_nabo_oficial_primeiro_e_interno_enquanto_nao_houver_oficial():
    cab = ["CULTIVAR", "LOTE", "GER. ROLO DE PAPEL", "ROLO DE PAPEL E.A.",
           "OFICIAL GER. ROLO DE PAPEL", "OFICIAL ROLO DE PAPEL E.A."]
    com, sem = a.parse_inverno_lotes(_buf({"NABO": (cab, [["PE DE PATO", "N1", 90, 85, 87, 80],
                                                           ["PE DE PATO", "N2", 90, 85, None, None]])}))
    assert (com["germinacao"], com["vigor"]) == (87, 80)
    # antes ficava sem germinação até chegar a oficial
    assert (sem["germinacao"], sem["vigor"]) == (90, 85)


def test_cevada_aba_propria_continua_usando_oficial_ambev():
    cab = ["CULTIVAR", "LOTE", "GER. ROLO DE PAPEL", "OFICIAL AMBEV"]
    com, sem = a.parse_inverno_lotes(_buf({"CEVADA": (cab, [["ABI VALENTE", "C1", 93, 95], ["ABI VALENTE", "C2", 93, None]])}))
    assert com["germinacao"] == 95 and sem["germinacao"] == 93


def test_colunas_oficiais_ficam_preservadas_em_analises():
    cab = ["CULTIVAR", "LOTE", "OFICIAL PH", "OFICIAL AMBEV", "OFICIAL TETRAZOLIO VIABILIDADE", "PH "]
    l, = a.parse_inverno_lotes(_buf({"TRIGO": (cab, [["TBIO BLANC", "T1", 78.5, 96, 99, 77]])}))
    assert l["analises"] == {"OFICIAL PH": 78.5, "OFICIAL AMBEV": 96, "OFICIAL TETRAZOLIO VIABILIDADE": 99, "PH": 77}


CAB_AMBEV = ["DATA", "CULTIVAR", "CATEGORIA ", "PMS", "GER. ROLO DE PAPEL", "ROLO DE PAPEL E.A.", "OFICIAL AMBEV", "LOTE"]


def test_ambev_oficial_ambev_e_a_germinacao_oficial_da_cevada():
    """Confirmado pela Qualidade em 28/12/2026. Sem ela, vale GER. ROLO DE PAPEL; o vigor não muda
    e O.C AMBEV (outras cultivares) nunca é lida como germinação."""
    cab = CAB_AMBEV + ["O.C AMBEV"]
    b = _buf({"PGW": (["LOTE", "CULTIVAR"], []),
              "AMBEV": (cab, [["18/11/2026", "ABI VALENTE", "C1", 43.6, 93, 95, 97, "ZVALG56001", 1],
                              ["18/11/2026", "ABI VALENTE", "C1", 43.1, 84, 87, None, "ZVALG56002", 1],
                              ["18/11/2026", "ABI VALENTE", "C1", 43.1, None, 87, None, "ZVALG56003", 1]])})
    com, sem, nada = a.juntar_servico_inverno(b, [])
    assert (com["germinacao"], com["vigor"]) == (97, 95)
    assert com["analises"]["OFICIAL AMBEV"] == 97 and com["analises"]["GER. ROLO DE PAPEL"] == 93
    assert (sem["germinacao"], sem["vigor"]) == (84, 87)
    assert nada["germinacao"] is None


def test_servico_vigor_oficial_primeiro():
    cab = ["LOTE", "CULTIVAR", "CULTURA", "ROLO DE PAPEL E.A.", "OFICIAL VIGOR", "VIGOR UCS %"]
    b = _buf({"PGW": (cab, [["P1", "IMPACTA", "AVEIA BRANCA", 99, 81, 88], ["P2", "IMPACTA", "AVEIA BRANCA", 99, None, 88],
                            ["P3", "IMPACTA", "AVEIA BRANCA", 99, None, None]])})
    p1, p2, p3 = a.juntar_servico_inverno(b, [])
    assert (p1["vigor"], p2["vigor"], p3["vigor"]) == (81, 88, 99)


def test_reanalise_oficial_primeiro_mesmo_vindo_depois_na_planilha():
    cab = ["CULTURA", "CULTIVAR", "LOTE", "ROLO DE PAPEL E.A.", "OFICIAL VIGOR", "PUREZA", "OFICIAL PUREZA"]
    b = _buf({"REANÁLISE 25": (cab, [["AVEIA BRANCA", "IPR SUPREMA", "26AB310", 90, 97, 99.0, 100.0],
                                     ["AVEIA BRANCA", "IPR SUPREMA", "26AB311", 90, None, 99.0, None]])})
    r1, r2 = a.parse_inverno_reanalises(b, [])
    assert (r1["vigor"], r1["pureza"]) == (97, 100.0)
    assert (r2["vigor"], r2["pureza"]) == (90, 99.0)


def test_comprados_mantem_ordem_ucs_e_oficial_vence_se_existir():
    cab = ["CULTURA", "CULTIVAR", "LOTE SCV ", "GER. ROLO DE PAPEL", "ROLO DE PAPEL E.A.", "GERMINAÇÃO UCS", "VIGOR UCS"]
    l, = a.parse_inverno_comprados(_buf({"LOTES COMPRADOS": (cab, [["Trigo", "TBIO", "C1", 80, 70, 85, 75]])}), [])
    assert (l["germinacao"], l["vigor"]) == (85, 75)
    cab2 = cab + ["OFICIAL GERMINAÇÃO"]
    l, = a.parse_inverno_comprados(_buf({"LOTES COMPRADOS": (cab2, [["Trigo", "TBIO", "C1", 80, 70, 85, None, 91]])}), [])
    assert (l["germinacao"], l["vigor"]) == (91, 70)


# ---------------------------------------------------------------- Central de Lotes

def _soja(**k):
    base = {"lote": "26S01F", "cultivar": "X", "ranking": "A", "germ": 92.0, "vigor": 89.0,
            "germ_oficial": 97.0, "vigor_oficial": 87.0}
    base.update(k)
    return cl.resumir_qualidade({"LOTS": [base]})["SOJA2526_26S01F"]


def test_central_soja_mostra_o_oficial_e_a_fonte():
    q = _soja()
    assert (q["germ"], q["germFonte"], q["vigor"], q["vigorFonte"]) == (97.0, "oficial", 87.0, "oficial")
    q = _soja(germ_oficial=None, vigor_oficial=None)
    assert (q["germ"], q["germFonte"], q["vigor"], q["vigorFonte"]) == (92.0, "interno", 89.0, "interno")
    q = _soja(germ_oficial=None, germ=None)
    assert (q["germ"], q["germFonte"]) == (None, None)
    assert q["classe"] == "A"          # classificação da soja não muda


def test_central_inverno_registra_a_fonte(monkeypatch):
    monkeypatch.setattr(cl, "status_qualidade_inverno", lambda lista: [None] * len(lista))
    lotes = [{"cultura": "Aveia Branca", "lote": "27AB01", "germinacao": 80, "vigor": 75,
              "analises": {"GER. ROLO DE PAPEL": 94, "       OFICIAL GERMINAÇÃO ": 80, "OFICIAL VIGOR": 75}},
             {"cultura": "Aveia Branca", "lote": "27AB53", "germinacao": 64, "vigor": 77,
              "analises": {"GER. ROLO DE PAPEL": 64, "ROLO DE PAPEL E.A.": 77, "OFICIAL PMS": 23.1}}]
    q = cl.resumir_qualidade({"LOTS_INVERNO": lotes})
    of, it = q["INV2626_AVEIA_BRANCA_27AB01"], q["INV2626_AVEIA_BRANCA_27AB53"]
    assert (of["germ"], of["germFonte"], of["vigor"], of["vigorFonte"]) == (80, "oficial", 75, "oficial")
    assert (it["germ"], it["germFonte"], it["vigor"], it["vigorFonte"]) == (64, "interno", 77, "interno")
