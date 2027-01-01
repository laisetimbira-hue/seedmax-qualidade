"""Consulta de lote de soja para vendedores: recorte, campos liberados e
duplicidades. Dados de exemplo inventados; nenhum dado real."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))

from consulta_lote import (
    CAMPOS_LIBERADOS,
    PENEIRA_MM,
    montar_consulta,
    normalizar_lote,
    peneira_letra_mm,
)

PROIBIDOS = {
    "ubs", "empresa", "lote_origem", "kg", "bags", "peso_bag", "umidade",
    "hipoclorito", "tz_viab", "tz_vigor", "rank_tz", "germ", "vigor",
    "ranking", "lotId", "sementes_m",
}


def proprio(lote="26S1047", ranking="B", **extra):
    base = {
        "lote": lote, "cultivar": "ZEUS", "categoria": "S1", "peneira": "E",
        "ubs": "SCV", "germ": 99, "vigor": 98,  # internos: nunca vão
        "germ_oficial": 94, "vigor_oficial": 90, "ranking": ranking,
        "status": "Bom", "bags": 10, "kg": 10000, "pms_etq": 186.4,
        "umidade": 12.1, "hipoclorito": 3, "tz_viab": 95, "tz_vigor": 88,
    }
    base.update(extra)
    return base


def comprado(lote="26S2001", status="APROVADO", **extra):
    base = {
        "lote": lote, "lote_origem": "ORIGEM-9", "empresa": "EMPRESA X",
        "cultivar": "TITANIUM", "categoria_origem": "C2",
        "categoria_reembalado": "S2", "peneira": "C",
        "germ_oficial": 92, "vigor_oficial": 85, "status": status,
        "bags": 5, "kg": 5000, "peso_bag": 1000, "pms_etq": 170.0,
    }
    base.update(extra)
    return base


def test_proprios_aprovado_e_condicional_entram_reprovado_e_pendente_fora():
    docs, rel = montar_consulta(
        [proprio("26S1", "A"), proprio("26S2", "B"), proprio("26S3", "BV"),
         proprio("26S4", "C"), proprio("26S5", "D"), proprio("26S6", "X"),
         proprio("26S7", "Z")],
        [],
    )
    assert set(docs) == {"26S1", "26S2", "26S3", "26S4"}
    assert docs["26S1"]["status"] == "Aprovado"
    assert docs["26S4"]["status"] == "Condicional"
    assert rel["contagem"]["proprio_status_fora_do_recorte"] == 2
    assert rel["contagem"]["proprio_status_desconhecido"] == 1


def test_comprados_so_status_literal_reconhecido():
    docs, rel = montar_consulta([], [
        comprado("26S10", "APROVADO"), comprado("26S11", "Condicional"),
        comprado("26S12", "REPROVADO"), comprado("26S13", "em análise"),
        comprado("26S14", None), comprado("26S15", "OK"),
    ])
    assert set(docs) == {"26S10", "26S11"}
    assert docs["26S11"]["status"] == "Condicional"
    # categoria do reembalado, sem empresa nem lote de origem
    assert docs["26S10"]["categoria"] == "S2"
    assert rel["contagem"]["comprado_status_desconhecido_ou_fora"] == 4


def test_so_dados_oficiais_e_campos_liberados():
    docs, _ = montar_consulta([proprio()], [comprado()])
    for doc in docs.values():
        assert tuple(doc) == CAMPOS_LIBERADOS
        assert not (set(doc) & PROIBIDOS)
    # germinação/vigor internos (99/98) não vazam; valem os oficiais
    assert docs["26S1047"]["germinacaoOficial"] == 94
    assert docs["26S1047"]["vigorOficial"] == 90
    assert "94%" in docs["26S1047"]["motivo"]


def test_sem_germinacao_oficial_fica_fora_ausencia_nao_e_zero():
    docs, rel = montar_consulta(
        [proprio("26S20", germ_oficial=None), proprio("26S21", germ_oficial=0)],
        [comprado("26S22", germ_oficial=None)],
    )
    # 0% oficial é dado (entra, status manda); ausência fica fora
    assert set(docs) == {"26S21"}
    assert docs["26S21"]["germinacaoOficial"] == 0
    assert rel["contagem"]["proprio_sem_germinacao_oficial"] == 1
    assert rel["contagem"]["comprado_sem_germinacao_oficial"] == 1


def test_peneira_letras_a_i_e_desconhecida_sem_mm():
    esperado = {"A": 5.5, "B": 5.75, "C": 6.0, "D": 6.25, "E": 6.5,
                "F": 6.75, "G": 7.0, "H": 7.25, "I": 7.5}
    assert PENEIRA_MM == esperado
    for letra, mm in esperado.items():
        assert peneira_letra_mm(letra) == (letra, mm)
        assert peneira_letra_mm(letra.lower()) == (letra, mm)
    # Classes reais da planilha: mostradas como estão, sem mm inventado
    assert peneira_letra_mm("P1") == ("P1", None)
    assert peneira_letra_mm("p2") == ("P2", None)
    assert peneira_letra_mm("S/P") == ("S/P", None)
    for fora in ("", None, "J", "5,5"):
        assert peneira_letra_mm(fora) == (None, None)
    docs, rel = montar_consulta([proprio(peneira="P2")], [comprado(peneira="P1")])
    assert docs["26S1047"]["peneiraLetra"] == "P2"
    assert docs["26S1047"]["peneiraMm"] is None
    assert rel["peneira_valores_publicados"] == {"comprado:P1": 1, "proprio:P2": 1}


def test_duplicado_entre_proprios_e_comprados_fica_fora():
    docs, rel = montar_consulta(
        [proprio("26S30", "A"), proprio("26S31", "A"), proprio("26S31", "A")],
        [comprado("26s30", "APROVADO"), comprado("26S32", "APROVADO")],
    )
    # 26S30 existe dos dois lados e 26S31 repetido: nenhum dos dois entra
    assert set(docs) == {"26S32"}
    assert rel["chaves_duplicadas"] == 2
    assert rel["contagem"]["proprio_duplicado"] == 3
    assert rel["contagem"]["comprado_duplicado"] == 1


def test_duplicado_com_um_reprovado_tambem_fica_fora():
    docs, _ = montar_consulta(
        [proprio("26S40", "D")], [comprado("26S40", "APROVADO")]
    )
    assert docs == {}


def test_normalizacao_busca_numero_completo():
    assert normalizar_lote(" 26s-1047 ") == "26S1047"
    assert normalizar_lote("26S1047") == "26S1047"
    assert normalizar_lote("") == ""
    assert normalizar_lote(None) == ""
    # parcial continua parcial: não casa com o completo
    assert normalizar_lote("26S104") != normalizar_lote("26S1047")


def test_sem_cultivar_ou_categoria_fica_fora():
    docs, rel = montar_consulta(
        [proprio("26S50", cultivar=None), proprio("26S51", categoria="")],
        [comprado("26S52", categoria_reembalado=None, categoria_origem=None)],
    )
    assert docs == {}
    assert rel["publicados"] == 0


def test_vigor_e_pms_ausentes_entram_como_none():
    docs, rel = montar_consulta(
        [proprio(vigor_oficial=None, pms_etq=None)], []
    )
    doc = docs["26S1047"]
    assert doc["vigorOficial"] is None
    assert doc["pmsEtiqueta"] is None
    assert rel["contagem"]["proprio_sem_vigor_oficial"] == 1
    assert rel["contagem"]["proprio_sem_pms"] == 1
