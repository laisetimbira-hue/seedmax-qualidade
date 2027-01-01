#!/usr/bin/env python3
"""
SEEDMAX — consulta de lote de soja para vendedores (conjunto reduzido).

Lê os conjuntos JÁ PUBLICADOS da Qualidade (LOTS e LOTES_COMPRADOS, coleção
"qualidade/") e grava uma coleção separada, "consulta_lotes_soja/", com UM
documento por lote e SOMENTE os campos liberados para o vendedor:

    lote, cultivar, categoria, germinacaoOficial, vigorOficial,
    pmsEtiqueta, peneiraLetra, peneiraMm, status, motivo

Decisões da Laíse (2026-12-31):
  - só soja; Inverno e Nosso Plantio fora;
  - próprios (LOTS) e comprados (LOTES_COMPRADOS) entram;
  - só Aprovado e Condicional; reprovado/pendente/fora do recorte NÃO é
    gravado (a consulta responde "lote não encontrado");
  - germinação e vigor OFICIAIS (nunca os internos).

Nunca vão para a consulta: origem, empresa, lote de origem, produtor/UBS,
kg, bags, estoque, localização, TZ, umidade, hipoclorito, preço.

A coleção reduzida continua FECHADA nas regras do Firestore (ninguém lê pelo
navegador). Quem responde ao vendedor é a função intermediária
(consulta-funcao/), que busca um lote por vez pelo número completo exato e
limita tentativas por IP. Sem a função implantada, nada fica exposto.

Uso (mesma credencial do robô da Qualidade, só em secret/ambiente):
    cd scripts && python consulta_lote.py            # grava o conjunto reduzido
    cd scripts && python consulta_lote.py --simular  # só conta, não grava

Para testes sem Firebase: SEEDMAX_DESTINO=pasta:/caminho (mesmo formato do
seedmax_dados) lê os conjuntos da pasta e grava a consulta em
<caminho>/consulta_lotes_soja.json.
"""

import argparse
import hashlib
import json
import os
import pathlib
import re
import sys
import unicodedata
from collections import Counter
from datetime import datetime, timezone, timedelta

import seedmax_dados as store

COLECAO_CONSULTA = "consulta_lotes_soja"

# Peneira da soja definida pela Laíse (2026-12-31): letra -> milímetros.
PENEIRA_MM = {
    "A": 5.5, "B": 5.75, "C": 6.00, "D": 6.25, "E": 6.50,
    "F": 6.75, "G": 7.00, "H": 7.25, "I": 7.50,
}

# Próprios: classificação interna do robô (classificar em atualizar.py).
# A/B/BV são os aprovados (APROVADOS em atualizar.py); C é condicional;
# D (ruim) e X (pendente) ficam fora. Classe desconhecida fica fora.
STATUS_PROPRIO = {
    "A": "Aprovado", "B": "Aprovado", "BV": "Aprovado", "C": "Condicional",
}

# Comprados: status manual da planilha. No código atual, a Central de Lotes
# (scripts/central_lotes.py, resumir_qualidade) só reconhece "APROVADO";
# qualquer outro texto vira pendente. Aqui só entram os rótulos literais
# APROVADO/APROVADA e CONDICIONAL; texto desconhecido fica fora, sem chute.
STATUS_COMPRADO = {
    "APROVADO": "Aprovado", "APROVADA": "Aprovado", "CONDICIONAL": "Condicional",
}

CAMPOS_LIBERADOS = (
    "lote", "cultivar", "categoria", "germinacaoOficial", "vigorOficial",
    "pmsEtiqueta", "peneiraLetra", "peneiraMm", "status", "motivo",
)


def normalizar_lote(valor):
    """Chave de busca: maiúsculas, sem espaço/hífen/ponto. A busca continua
    sendo pelo número COMPLETO: normalizar não completa número parcial."""
    if valor is None:
        return ""
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    return re.sub(r"[^A-Z0-9]", "", str(valor).strip().upper())


def _sem_acento(texto):
    return "".join(
        c for c in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(c)
    )


def _numero(valor):
    """Número ou None. Ausência é None, nunca zero; texto com vírgula aceito."""
    if valor is None or isinstance(valor, bool):
        return None
    if isinstance(valor, (int, float)):
        return None if valor != valor else float(valor)  # NaN -> None
    texto = str(valor).strip().replace(",", ".")
    if not texto or texto.startswith("="):
        return None
    try:
        return float(texto)
    except ValueError:
        return None


def _percentual(valor):
    n = _numero(valor)
    if n is None or n < 0 or n > 100:
        return None
    return round(n, 1)


def _texto(valor):
    if valor is None:
        return None
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    texto = str(valor).strip()
    return texto or None


def peneira_letra_mm(valor):
    """(classe, mm). Letra A–I tem mm definido pela Laíse. As classes
    reais da planilha de soja hoje são P1/P2 (e S/P): elas são mostradas
    como estão, SEM mm inventado, até a Laíse definir a correspondência
    de P1/P2 ou onde está a letra A–I. Valor desconhecido/vazio: (None, None)."""
    texto = _texto(valor)
    if not texto:
        return None, None
    bruto = texto.upper().replace(" ", "")
    if re.fullmatch(r"S/?P", bruto) or bruto == "SEM":
        return "S/P", None
    m = re.fullmatch(r"(?:P|PENEIRA)0*(\d+)", bruto)
    if m:
        return f"P{int(m.group(1))}", None
    limpo = re.sub(r"[^A-Z]", "", texto.upper().replace("PENEIRA", ""))
    if limpo in PENEIRA_MM:
        return limpo, PENEIRA_MM[limpo]
    return None, None


def _motivo(status, germinacao, vigor):
    partes = [f"germinação oficial {germinacao:g}%".replace(".", ",")]
    if vigor is not None:
        partes.append(f"vigor oficial {vigor:g}%".replace(".", ","))
    return f"{status} · " + " · ".join(partes)


def _documento(origem, item, status):
    """Documento reduzido ou (None, motivo_da_exclusao)."""
    lote = _texto(item.get("lote"))
    cultivar = _texto(item.get("cultivar"))
    if origem == "proprio":
        categoria = _texto(item.get("categoria"))
    else:
        # comprado: categoria que vale para venda é a do reembalado;
        # sem ela, a de origem (mesma ordem da Central de Lotes)
        categoria = _texto(item.get("categoria_reembalado")) or _texto(item.get("categoria_origem"))
    germinacao = _percentual(item.get("germ_oficial"))
    vigor = _percentual(item.get("vigor_oficial"))
    pms = _numero(item.get("pms_etq"))
    if pms is not None and pms <= 0:
        pms = None
    letra, mm = peneira_letra_mm(item.get("peneira"))

    if not lote or not normalizar_lote(lote):
        return None, "sem_numero_lote"
    if not cultivar:
        return None, "sem_cultivar"
    if not categoria:
        return None, "sem_categoria"
    if germinacao is None:
        # decisão: dados oficiais. Sem germinação oficial não entra,
        # mesmo que exista germinação interna.
        return None, "sem_germinacao_oficial"

    doc = {
        "lote": lote,
        "cultivar": cultivar,
        "categoria": categoria,
        "germinacaoOficial": germinacao,
        "vigorOficial": vigor,
        "pmsEtiqueta": round(pms, 1) if pms is not None else None,
        "peneiraLetra": letra,
        "peneiraMm": mm,
        "status": status,
        "motivo": _motivo(status, germinacao, vigor),
    }
    assert tuple(doc) == CAMPOS_LIBERADOS
    return doc, None


def montar_consulta(lots, comprados):
    """(documentos, relatorio). documentos: {chave_normalizada: doc}.

    Lote repetido (dentro do mesmo conjunto ou entre próprios e comprados)
    é ambíguo: TODAS as ocorrências ficam fora, mesmo que uma seja aprovada
    e a outra reprovada. Número de lote sozinho não desempata origem.
    """
    candidatos = []  # (chave, origem, item, status_ou_None, exclusao_ou_None)
    contagem = Counter()

    for item in lots or []:
        if not isinstance(item, dict):
            contagem["proprio_registro_invalido"] += 1
            continue
        classe = (_texto(item.get("ranking")) or "").upper()
        status = STATUS_PROPRIO.get(classe)
        exclusao = None if status else (
            "proprio_status_fora_do_recorte" if classe in ("D", "X")
            else "proprio_status_desconhecido"
        )
        candidatos.append((normalizar_lote(item.get("lote")), "proprio", item, status, exclusao))

    for item in comprados or []:
        if not isinstance(item, dict):
            contagem["comprado_registro_invalido"] += 1
            continue
        rotulo = _sem_acento((_texto(item.get("status")) or "").upper())
        status = STATUS_COMPRADO.get(rotulo)
        exclusao = None if status else "comprado_status_desconhecido_ou_fora"
        candidatos.append((normalizar_lote(item.get("lote")), "comprado", item, status, exclusao))

    chaves = Counter(c[0] for c in candidatos if c[0])
    duplicadas = {k for k, n in chaves.items() if n > 1}

    documentos = {}
    peneira_valores = Counter()
    for chave, origem, item, status, exclusao in candidatos:
        if chave and chave in duplicadas:
            contagem[f"{origem}_duplicado"] += 1
            continue
        if exclusao:
            contagem[exclusao] += 1
            continue
        doc, falta = _documento(origem, item, status)
        if doc is None:
            contagem[f"{origem}_{falta}"] += 1
            continue
        documentos[chave] = doc
        contagem[f"{origem}_{status.lower()}"] += 1
        if doc["vigorOficial"] is None:
            contagem[f"{origem}_sem_vigor_oficial"] += 1
        if doc["pmsEtiqueta"] is None:
            contagem[f"{origem}_sem_pms"] += 1
        if doc["peneiraLetra"] is None:
            contagem[f"{origem}_sem_peneira_letra"] += 1
        # Diagnóstico agregado (sem listar lotes): valores brutos de
        # peneira dos publicados, para conferir o formato real da planilha.
        bruto = _texto(item.get("peneira")) or "(vazio)"
        peneira_valores[f"{origem}:{bruto.upper()}"] += 1

    relatorio = {
        "total_proprios": len(lots or []),
        "total_comprados": len(comprados or []),
        "publicados": len(documentos),
        "chaves_duplicadas": len(duplicadas),
        "contagem": dict(sorted(contagem.items())),
        "peneira_valores_publicados": dict(sorted(peneira_valores.items())),
    }
    return documentos, relatorio


def _hash_documentos(documentos):
    texto = json.dumps(documentos, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()[:16]


def sincronizar_firestore(db, documentos, carimbo):
    """Grava a coleção reduzida inteira de forma idempotente: cria/atualiza
    os lotes do recorte e apaga os que saíram dele. Não toca em qualidade/.
    Devolve (gravados, apagados)."""
    col = db.collection(COLECAO_CONSULTA)
    existentes = {d.id for d in col.stream()}
    desejados = set(documentos) | {"_meta"}

    lote = db.batch()
    operacoes = 0

    def _flush():
        nonlocal lote, operacoes
        if operacoes:
            lote.commit()
            lote = db.batch()
            operacoes = 0

    for chave, doc in documentos.items():
        lote.set(col.document(chave), doc)
        operacoes += 1
        if operacoes >= 400:
            _flush()
    lote.set(col.document("_meta"), {
        "atualizadoEm": carimbo,
        "lotes": len(documentos),
        "hash": _hash_documentos(documentos),
        "campos": list(CAMPOS_LIBERADOS),
    })
    operacoes += 1
    apagados = existentes - desejados
    for doc_id in apagados:
        lote.delete(col.document(doc_id))
        operacoes += 1
        if operacoes >= 400:
            _flush()
    _flush()
    return len(documentos), len(apagados)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Publica a consulta reduzida de lotes de soja.")
    parser.add_argument("--simular", action="store_true", help="só conta; não grava nada")
    args = parser.parse_args(argv)

    destino = store.conectar()
    _, publicado = store.ler_conjuntos(destino)
    lots = publicado.get("LOTS")
    comprados = publicado.get("LOTES_COMPRADOS")
    if lots is None or comprados is None:
        raise SystemExit("ERRO: conjuntos LOTS/LOTES_COMPRADOS não publicados; nada foi gravado.")

    documentos, relatorio = montar_consulta(lots, comprados)
    # Log sem listar lotes: o repositório e o log do Actions são públicos.
    print("consulta de lote (soja): " + json.dumps(relatorio, ensure_ascii=False), flush=True)

    if args.simular:
        print("simulação: nada gravado.", flush=True)
        return 0

    carimbo = datetime.now(timezone(timedelta(hours=-3))).strftime("%d/%m/%Y %H:%M")
    if hasattr(destino, "db"):
        gravados, apagados = sincronizar_firestore(destino.db, documentos, carimbo)
        print(f"coleção {COLECAO_CONSULTA}: {gravados} lote(s), {apagados} removido(s).", flush=True)
    else:
        pasta = pathlib.Path(os.environ["SEEDMAX_DESTINO"][len("pasta:"):])
        (pasta / f"{COLECAO_CONSULTA}.json").write_text(
            json.dumps(documentos, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8"
        )
        print(f"arquivo local {COLECAO_CONSULTA}.json gravado.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
