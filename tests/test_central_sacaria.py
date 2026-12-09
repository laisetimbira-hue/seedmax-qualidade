"""Central de Lotes × sacaria do RASTREL (sacas SC em pilhas e paletes NFC) — sem rede, sem Firebase.
Dados FICTÍCIOS. Rodar: python -m pytest tests/test_central_sacaria.py -q"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import central_lotes as cl  # noqa: E402
from test_central_lotes import AP, bags, lote, montar, ordem  # noqa: E402


def pilha(id_, lote_, saldo, inicial=None, tipo="pilha", especie="Soja", cultivar="Zeus", trat="", status=None):
    return {"id": id_, "lote": lote_, "tipo": tipo, "especie": especie, "cultivar": cultivar, "tratamento": trat,
            "saldo_sc": saldo, "inicial_sc": inicial if inicial is not None else saldo,
            "status": status or ("esgotado" if saldo == 0 else "em_estoque")}


def mov(id_, tipo, sac, qtd, destino="", oc=None, estorna=None):
    m = {"id": id_, "tipo": tipo, "sacaria_id": sac, "qtd_sc": qtd, "destino": destino}
    if oc:
        m["numero_oc"] = oc
    if estorna:
        m["estorna_mov"] = estorna
    return m


def consolidar(lots=(), ordens=(), bs=(), sac=(), movs=(), rastrel=True):
    q = cl.resumir_qualidade({"LOTS": list(lots)})
    t, _ = cl.resumir_tsi(list(ordens))
    r = cl.resumir_rastrel(list(bs))
    sc = cl.resumir_sacaria(list(sac), list(movs), cl.indice_codigos(q, t, r))
    return cl.consolidar(q, t, r, AP, "agora", rastrel_conectado=rastrel, sacaria=sc), sc


def test_sem_sacaria_documentos_identicos():
    """Lotes sem sacas: o documento (e o hash) não muda — o robô não regrava a Central inteira."""
    lots, ords, bs = [lote("9A"), lote("9B")], [ordem("1", "9A")], bags("9A", 20)
    antes = montar(lots, ords, bs)
    depois, _ = consolidar(lots, ords, bs, sac=[pilha("p1", "9C", 5)])
    for k in ("SOJA2526_9A", "SOJA2526_9B"):
        assert depois[k] == antes[k]
        assert "sacaria" not in depois[k]


def test_saldo_saidas_por_destino_estorno_e_ocs():
    sac = [pilha("p1", "26S700A", 4, 10), pilha("pal1", "26S700A", 0, 6, tipo="palete")]
    movs = [mov("m1", "entrada", "p1", 10), mov("m2", "saida", "p1", 3, "Expedição", oc="9901"),
            mov("m3", "saida", "p1", 3, "Indústria"), mov("m4", "saida", "pal1", 6, "Expedição", oc="9902"),
            mov("estorno-m5", "estorno", "pal1", 2, "Expedição", estorna="m5"),
            mov("m5", "saida", "pal1", 2, "Expedição", oc="9903"), mov("m6", "correcao", "p1", 0)]
    d, _ = consolidar([lote("26S700A")], sac=sac, movs=movs)
    s = d["SOJA2526_26S700A"]["sacaria"]
    assert (s["pilhas"], s["paletes"], s["esgotadas"], s["emEstoqueSC"], s["entradaSC"]) == (1, 1, 1, 4, 16)
    assert s["saidasSC"] == {"Expedição": 9, "Indústria": 3}
    assert (s["expedidoSC"], s["industriaSC"], s["estornadoSC"], s["correcoes"]) == (9, 3, 2, 1)
    assert s["ocs"] == ["9901", "9902"]                       # a saída estornada (OC 9903) não conta
    assert s["lotIdPresumido"] is False
    doc = d["SOJA2526_26S700A"]
    assert doc["origens"]["sacaria"] is True and "RASTREL" in doc["modulos"]


def test_lote_casado_pelo_codigo_com_o_inverno():
    """A sacaria não grava safra: 'Aveia' casa com o lote de Aveia Branca que já existe."""
    q = {"INV2626_AVEIA_BRANCA_99AV001": {"lotCode": "99AV001"}, "SOJA2526_26S1A": {"lotCode": "26S1A"}}
    assert cl.lot_id_sacaria("99AV001", "Aveia", cl.indice_codigos(q)) == ("INV2626_AVEIA_BRANCA_99AV001", False)
    assert cl.lot_id_sacaria("26S1A", "Soja", cl.indice_codigos(q)) == ("SOJA2526_26S1A", False)
    # sem correspondência: espécie decide (presumido)
    assert cl.lot_id_sacaria("99TR002", "Trigo", {}) == ("INV2626_TRIGO_99TR002", True)
    assert cl.lot_id_sacaria("26S9Z", "", {}) == ("SOJA2526_26S9Z", True)
    # mesmo código no Verão e no Inverno: fica o da safra da espécie
    dois = {"X1": {"SOJA2526_77X", "INV2626_TRIGO_77X"}}
    assert cl.lot_id_sacaria("X1", "Trigo", dois) == ("INV2626_TRIGO_77X", False)


def test_lote_so_em_sacas_expedicao_pelas_sacas():
    sac = [pilha("p1", "26S800B", 0, 5)]
    movs = [mov("m1", "saida", "p1", 5, "Expedição", oc="9910")]
    d, _ = consolidar([lote("26S800B")], sac=sac, movs=movs)
    e = d["SOJA2526_26S800B"]["etapas"]
    assert e["expedicao"] == {"estado": "CONCLUIDO", "texto": "5 SC expedidas."}
    assert e["rastrel"]["estado"] == "INDETERMINADO" and "Lote em sacas" in e["rastrel"]["texto"]
    assert d["SOJA2526_26S800B"]["rastrelStatus"] == "SEM BAGS"     # status de bags não muda


def test_etapa_expedicao_sacaria_estados():
    base = {"saidasSC": {}, "expedidoSC": 0, "industriaSC": 0, "emEstoqueSC": 7}
    assert cl._etapa_expedicao_sacaria(base)["estado"] == "PENDENTE"
    assert cl._etapa_expedicao_sacaria({**base, "expedidoSC": 3, "saidasSC": {"Expedição": 3}})["estado"] == "EM_ANDAMENTO"
    z = {**base, "emEstoqueSC": 0}
    assert cl._etapa_expedicao_sacaria({**z, "industriaSC": 4, "saidasSC": {"Indústria": 4}})["estado"] == "INDUSTRIA"
    assert cl._etapa_expedicao_sacaria({**z, "expedidoSC": 2, "industriaSC": 4})["estado"] == "MISTO"


def test_lote_com_bags_e_sacas_mantem_expedicao_dos_bags():
    lots, bs = [lote("26S1B", bags=2)], bags("26S1B", 2)
    antes = montar(lots, [ordem("1", "26S1B", qtd=2)], bs)
    d, _ = consolidar(lots, [ordem("1", "26S1B", qtd=2)], bs, sac=[pilha("p1", "26S1B", 3)])
    assert d["SOJA2526_26S1B"]["etapas"] == antes["SOJA2526_26S1B"]["etapas"]
    assert d["SOJA2526_26S1B"]["sacaria"]["emEstoqueSC"] == 3


def test_alertas_sacas_reprovado_e_fora_da_qualidade():
    d, _ = consolidar([lote("26S2R", ranking="D")], sac=[pilha("p1", "26S2R", 4)])
    al = {x["codigo"]: x for x in d["SOJA2526_26S2R"]["divergencias"]}
    assert al["movimentado_reprovado"]["rastrel"] == "4 SC em sacaria"
    d, _ = consolidar(sac=[pilha("p2", "99TR003", 6, especie="Trigo", cultivar="TBIO FICTICIO")])
    doc = d["INV2626_TRIGO_99TR003"]
    al = {x["codigo"]: x for x in doc["divergencias"]}
    assert "fora_da_qualidade" in al and al["rastrel_sem_qualidade"]["texto"].startswith("Sacas no RASTREL")
    assert doc["cultivar"] == "TBIO FICTICIO" and doc["safraPresumida"] is True
    assert doc["sacaria"]["lotIdPresumido"] is True


def test_rastrel_desligado_ou_sem_sacaria():
    d, sc = consolidar([lote("5A")], sac=[], movs=[])
    assert sc == {} and "sacaria" not in d["SOJA2526_5A"]
    assert cl.resumir_sacaria([{"id": "x", "lote": " "}], [mov("m", "saida", "nao-existe", 3, "Expedição")]) == {}
