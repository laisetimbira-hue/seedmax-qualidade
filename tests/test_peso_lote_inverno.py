"""Inverno: sem PESO LOTE, a QUANT. (nº de embalagens) não pode virar o peso do lote.
Caso real: 27AB50, 20 big bags de 700 kg gravados como "20 kg"."""
import io
import sys
from pathlib import Path

import openpyxl
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402

CAB = ["DATA", "CULTIVAR", "CATEGORIA", "LOTE", "EMBALAGEM", "QUANT.", "PESO LOTE", "OFICIAL GERMINAÇÃO"]


def _ler(embalagem, quant, peso, cab=CAB):
    wb = openpyxl.Workbook()
    wb.active.title = "TRIGO"
    linha = dict(zip(CAB, ["01/12/2026", "TBIO BLANC", "S1", "27T01", embalagem, quant, peso, 95]))
    wb.active.append(cab)
    wb.active.append([linha[c] for c in cab])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    [lote] = a.parse_inverno_lotes(buf)
    assert (lote["lote"], lote["germinacao"], lote["status"]) == ("27T01", 95, "Aprovado")
    return lote["kg"], lote["bags"]


@pytest.mark.parametrize("embalagem,quant,peso,esperado", [
    (700, 20, None, (14000, 20)),            # 27AB50
    ("700", 20, None, (14000, 20)),
    ("BB1000", 17, None, (17000, 17)),
    ("BB 600 kg", 8, None, (4800, 8)),
    (1000, 28, 27950, (27950, 28)),          # PESO LOTE informado: vale sempre
    (None, 28, 28000, (28000, 28)),
    (None, 20, None, (None, 20)),            # sem peso da embalagem: vazio, nunca 20 kg
    ("SC40", 300, None, (None, None)),       # saca não é big bag
    (40, 300, None, (None, None)),
    ("BB600/700", 20, None, (None, None)),   # dois pesos: não adivinha
    (1000, 28000, None, (None, None)),       # QUANT. com cara de kg: não multiplica
    (1000, 2.5, None, (None, None)),
    (1000, None, None, (None, None)),
])
def test_peso_do_lote(embalagem, quant, peso, esperado):
    assert _ler(embalagem, quant, peso) == esperado


def test_planilha_sem_a_coluna_peso_lote():
    assert _ler(700, 20, None, [c for c in CAB if c != "PESO LOTE"]) == (14000, 20)
