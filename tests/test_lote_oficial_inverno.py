"""Inverno: o código oficial do lote vem da coluna LOTE (o mesmo do
Beneficiamento). LOTE DE ORIGEM só é usado quando LOTE está vazio, e fica
guardado em lote_origem. Nenhum resultado de análise muda."""
import io
import sys
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402


def _buf(abas):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for nome, cab, linhas in abas:
        ws = wb.create_sheet(nome)
        ws.append(cab)
        for l in linhas:
            ws.append(l)
    b = io.BytesIO(); wb.save(b); b.seek(0)
    return b


CAB_CEVADA = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE DE ORIGEM", "LOTE", "PESO LOTE", "OFICIAL AMBEV", "PMS", "PH"]
CEVADA = [["01/11/2026", "ABI VALENTE", "C1", f"CAMPO {i}", f"ZVALG5600{i}", 20000, 95 - i, 45.0 + i, 65.0]
          for i in range(1, 9)]
CAB_AVEIA = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "PESO LOTE", "OFICIAL GERMINAÇÃO", "UMIDADE", "OFICIAL PMS", "PH"]
AVEIA = [["01/10/2026", "IPR ESMERALDA", "S2", f"27AB5{i}", 10000, None, 12.1, 30.2, 52.0] for i in range(0, 3)]


def test_cevada_usa_o_codigo_oficial_e_guarda_o_lote_de_origem():
    out = a.parse_inverno_lotes(_buf([("CEVADA", CAB_CEVADA, CEVADA)]))
    assert [l["lote"] for l in out] == [f"ZVALG5600{i}" for i in range(1, 9)]
    assert [l["lote_origem"] for l in out] == [f"CAMPO {i}" for i in range(1, 9)]
    assert {l["cultura"] for l in out} == {"Cevada"} and {l["cultivar"] for l in out} == {"ABI VALENTE"}
    # resultados e aprovação iguais aos da planilha
    assert [l["germinacao"] for l in out] == [95 - i for i in range(1, 9)]
    assert [l["status"] for l in out] == ["Aprovado"] * 5 + ["Reprovado"] * 3
    assert out[0]["analises"] == {"PMS": 46.0, "PH": 65.0}


def test_aba_so_com_lote_nao_muda():
    out = a.parse_inverno_lotes(_buf([("AVEIA BRANCA", CAB_AVEIA, AVEIA)]))
    assert [l["lote"] for l in out] == ["27AB50", "27AB51", "27AB52"]
    assert all("lote_origem" not in l for l in out)


def test_sem_lote_usa_lote_de_origem_como_antes():
    linhas = [["01/11/2026", "ABI VALENTE", "C1", "ZVALG56009", None, 20000, 92, None, None],
              ["01/11/2026", "ABI VALENTE", "C1", None, "   ", 20000, 92, None, None]]
    out = a.parse_inverno_lotes(_buf([("CEVADA", CAB_CEVADA, linhas)]))
    assert out[0]["lote"] == "ZVALG56009" and out[0]["lote_origem"] == "ZVALG56009"
    assert out[1]["lote"] is None and "lote_origem" not in out[1]


def test_varias_culturas_sem_misturar_nem_duplicar():
    out = a.parse_inverno_lotes(_buf([("AVEIA BRANCA", CAB_AVEIA, AVEIA), ("CEVADA", CAB_CEVADA, CEVADA)]))
    chaves = [(l["cultura"], l["lote"]) for l in out]
    assert len(chaves) == len(set(chaves)) == 11
    assert sum(1 for c, _ in chaves if c == "Cevada") == 8
