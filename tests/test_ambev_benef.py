"""AMBEV (Prestação de Serviço do Inverno): cultivar, categoria, embalagem,
bags e kg vêm do Beneficiamento, lote a lote; resultados de laboratório da
planilha de análises ficam intactos. PGW e produção própria não mudam."""
import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atualizar as a  # noqa: E402

# lote: (bags, kg, umidade, pms, tz, ph) — valores publicados em 03/12/2026
LOTES = {
    "ZVALG56001": (30, 24000, 11.87, 43.6, 100.0, 42.11),
    "ZVALG56002": (30, 24000, 12.11, 43.1, 99.0, 41.7),
    "ZVALG56003": (30, 24000, 14.73, 43.2, 97.0, 41.0),
    "ZVALG56004": (30, 24000, 12.27, 44.4, 99.0, 41.94),
    "ZVALG56005": (30, 24000, 12.0, 43.7, 100.0, 41.75),
    "ZVALG56006": (19, 15200, 12.63, 44.7, 100.0, 41.96),
    "ZVALG56007": (30, 24000, 12.18, 44.6, 98.0, 41.5),
    "ZVALG56008": (20, 16000, 11.88, 44.8, 97.0, 41.0),
}


def _servico_publicado():
    """Como o robô grava hoje a aba AMBEV (rótulos desalinhados)."""
    out = [{"empresa": "PGW", "cultura": "Aveia Branca", "cultivar": "CV PGW", "categoria": "S2",
            "lote": "PG01", "kg": 12000, "bags": 20, "embalagem": "BB600", "germinacao": 92,
            "status": "Aprovado", "pendencia": None, "analises": {"PMS": 31.4}}]
    for lote, (_, _, um, pms, tz, ph) in LOTES.items():
        out.append({"empresa": "AMBEV", "cultura": "Cevada", "cultivar": "CEVADA",
                    "categoria": "ABI VALENTE", "lote": lote, "data": "30/11/2026", "kg": None,
                    "bags": None, "embalagem": "19.0" if lote == "ZVALG56006" else "30.0",
                    "germinacao": None, "vigor": None, "status": None,
                    "pendencia": "Peso do lote a confirmar",
                    "analises": {"UMIDADE": um, "PMS": pms, "TETRAZOLIO VIABILIDADE": tz, "PH": ph}})
    return out


def _benef():
    det = [{"lote": lote, "cultivar": "ABI VALENTE", "cultura": "Cevada", "categoria": "BÁSICA",
            "embalagem": "BB800", "bags": b, "peso_bag": 800, "kg": kg, "empresa": "AMBEV"}
           for lote, (b, kg, *_) in LOTES.items()]
    return [
        {"cultivar": "ABI VALENTE", "cultura": "Cevada", "detail": det},
        # produção própria com o mesmo código: não pode ser usada para AMBEV
        {"cultivar": "OUTRA", "cultura": "Cevada", "detail": [
            {"lote": "ZVALG56001", "cultivar": "OUTRA", "cultura": "Cevada", "categoria": "S1",
             "embalagem": "BB1000", "bags": 99, "peso_bag": 1000, "kg": 99000}]},
        {"cultivar": "CV PGW", "cultura": "Aveia Branca", "detail": [
            {"lote": "PG01", "cultivar": "CV PGW", "cultura": "Aveia Branca", "categoria": "S2",
             "embalagem": "BB600", "bags": 20, "peso_bag": 600, "kg": 12000, "empresa": "PGW"}]},
    ]


@pytest.mark.parametrize("lote", sorted(LOTES))
def test_cada_lote_abi_valente(lote):
    out = {l["lote"]: l for l in a.completar_ambev_com_benef(_servico_publicado(), _benef())}
    l = out[lote]
    bags, kg, um, pms, tz, ph = LOTES[lote]
    assert (l["empresa"], l["cultura"], l["cultivar"], l["categoria"]) == ("AMBEV", "Cevada", "ABI VALENTE", "BÁSICA")
    assert (l["embalagem"], l["peso_bag"], l["bags"], l["kg"]) == ("BB800", 800, bags, kg)
    assert l["kg"] == l["bags"] * l["peso_bag"]
    assert l["analises"] == {"UMIDADE": um, "PMS": pms, "TETRAZOLIO VIABILIDADE": tz, "PH": ph}
    assert (l["germinacao"], l["status"], l["data"]) == (None, None, "30/11/2026")
    assert l["pendencia"] is None


def test_totais_sem_soma_indevida():
    amb = [l for l in a.completar_ambev_com_benef(_servico_publicado(), _benef()) if l["empresa"] == "AMBEV"]
    assert len(amb) == 8
    assert sum(l["bags"] for l in amb) == 219
    assert sum(l["kg"] for l in amb) == 175200


def test_pgw_intacta():
    antes = _servico_publicado()
    depois = a.completar_ambev_com_benef(copy.deepcopy(antes), _benef())
    assert depois[0] == antes[0]


def test_entrada_nao_e_alterada():
    antes = _servico_publicado()
    copia = copy.deepcopy(antes)
    a.completar_ambev_com_benef(antes, _benef())
    assert antes == copia


def test_lote_fora_do_benef_fica_como_esta():
    serv = _servico_publicado()
    serv[1] = dict(serv[1], lote="ZVALG99999")
    out = a.completar_ambev_com_benef(serv, _benef())
    assert out[1] == serv[1] and out[1]["pendencia"] == "Peso do lote a confirmar"


def test_lote_repetido_no_benef_nao_soma():
    benef = _benef()
    benef[0]["detail"].append(dict(benef[0]["detail"][0]))
    out = {l["lote"]: l for l in a.completar_ambev_com_benef(_servico_publicado(), benef)}
    assert out["ZVALG56001"]["kg"] is None and out["ZVALG56001"]["bags"] is None
    assert "Lote repetido no Beneficiamento" in out["ZVALG56001"]["pendencia"]


def test_divergencia_da_analise_vira_aviso():
    serv = _servico_publicado()
    serv[-1] = dict(serv[-1], bags=30)          # ZVALG56008: análise 30, Beneficiamento 20
    out = {l["lote"]: l for l in a.completar_ambev_com_benef(serv, _benef())}
    assert out["ZVALG56008"]["bags"] == 20
    assert out["ZVALG56008"]["pendencia"] == "Divergência: análise registra 30 bags"


def test_outra_cultura_nao_vincula():
    serv = _servico_publicado()
    serv[1] = dict(serv[1], cultura="Trigo")
    out = a.completar_ambev_com_benef(serv, _benef())
    assert out[1] == serv[1]


def test_sem_benef_ou_sem_servico():
    serv = _servico_publicado()
    assert a.completar_ambev_com_benef(serv, None) is serv
    assert a.completar_ambev_com_benef(None, _benef()) is None
