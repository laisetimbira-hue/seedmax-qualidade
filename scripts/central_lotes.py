"""
SEEDMAX — Central de Lotes (fase 1: SOMENTE LEITURA dos módulos)

Monta um índice-resumo por lote em lots/{lotId} no Firebase "seedmax",
consolidando:

  Qualidade  (seedmax-4c755 / qualidade/*)        — cultivar, categoria, peneira,
                                                    PMS, bags, classe/aprovação
  TSI        (estoquetsi / lotesTratamento)        — ordens com lote de semente
  RASTREL    (rastreabilidade-a511a / bags)        — bags, tags, expedição

Cadastro Mestre (nov/2026): lots/ é a UNIÃO  Qualidade ∪ TSI ∪ RASTREL.
  * Um lote aparece na Central se existir em QUALQUER uma das três fontes.
  * Verão e Inverno juntos (safra-inverno): a identidade do lote é
    SAFRA + CULTURA + LOTE (montar_id_lote). Verão/Soja mantém o ID histórico
    SOJA2526_<lote>; Inverno usa INV2626_<CULTURA>_<lote>. Registro sem
    safra/cultura é LIDO como SOJA2526/Soja (nada é regravado na origem).
    O mesmo número de lote em culturas/safras diferentes NUNCA é unido.
  * A chave não depende da fonte (codigo_lote normaliza o código), venha o
    lote de onde vier — o mesmo lote nunca ganha um segundo documento quando
    aparece depois em outra fonte (antes, lote fora da Qualidade usava
    SEMSAFRA_<lote> e virava outro documento quando chegava na Qualidade).
  * Cada fonte só preenche o próprio bloco (qualidade / tsi / rastrel);
    resultados laboratoriais vêm SÓ da Qualidade.
  * Documentos antigos SEMSAFRA_<lote> não são apagados: ficam presente=false
    com substituidoPor=<lotId novo>.

Regras desta fase:
  * TSI e RASTREL são SÓ LIDOS (credencial sem permissão de escrita).
  * Nada é gravado de volta em nenhum módulo; só lots/{lotId} no seedmax.
  * Nenhum documento de lots/ é apagado: lote que sumiu da origem fica com
    presente=false.
  * Não copia as coleções inteiras: só o resumo necessário para integrar.

Uso:
  python scripts/central_lotes.py sincronizar            # robô (GitHub Actions)
  python scripts/central_lotes.py sincronizar --simular  # só calcula, não grava
  python scripts/central_lotes.py provar-somente-leitura # TSI/RASTREL recusam escrita?

Variáveis de ambiente:
  FIREBASE_SERVICE_ACCOUNT  chave do robô do seedmax (já existe — grava lots/)
  CENTRAL_TSI=sim           liga a leitura do TSI     (credencial via WIF)
  CENTRAL_RASTREL=sim       liga a leitura do RASTREL (credencial via WIF)
  TSI_CREDENCIAIS / RASTREL_CREDENCIAIS
                            arquivo de credencial gerado pelo
                            google-github-actions/auth (Workload Identity
                            Federation — sem chave JSON permanente)
"""

import hashlib
import json
import os
import re
import subprocess
import sys
import unicodedata
from datetime import datetime, timezone, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

PROJETO_TSI = "estoquetsi"
PROJETO_RASTREL = "rastreabilidade-a511a"
# ---------------------------------------------------------------- SAFRA PADRÃO DE LEITURA
# Desde safra-inverno a Central consolida Verão e Inverno juntos (ver SAFRAS
# abaixo). SAFRA_ATIVA continua sendo a safra usada para LER registros antigos
# sem o campo "safra" (ordens do TSI e bags do RASTREL anteriores a nov/2026).
# O robô avisa no log quando encontrar ordens com safra desconhecida.
SAFRA_ATIVA = "SOJA2526"
SAFRA_PADRAO = SAFRA_ATIVA   # nome antigo, mantido por compatibilidade
SEM_SAFRA = "SEMSAFRA"
ESQUEMA = 2   # 2 = Cadastro Mestre (chave única por lote, campo origens)

# ---------------------------------------------------------------- SAFRAS (Verão + Inverno)
# A Central consolida as duas safras ao mesmo tempo. Os códigos são os que a
# Gestão de Qualidade já usa (seedmax_dados.SAFRA_VERAO / SAFRA_INVERNO).
# A MESMA regra de identificador existe no TSI e no RASTREL (index.html →
# montarIdLote); tests/test_regra_id_lote.py confere que as três dão o mesmo
# resultado.
SAFRA_VERAO = "SOJA2526"
SAFRA_INVERNO = "INV2626"
CULTURA_SOJA = "Soja"
CULTURAS_INVERNO = ["Trigo", "Cevada", "Aveia Branca", "Aveia Preta", "Nabo",
                    "Ervilha", "Ervilhaca", "Trigo Mourisco"]
SAFRAS = {
    SAFRA_VERAO: {"nome": "Verão 25/26", "culturas": [CULTURA_SOJA]},
    SAFRA_INVERNO: {"nome": "Inverno 26/26", "culturas": CULTURAS_INVERNO},
}
SEM_CULTURA = "SEMCULTURA"

# ---------------------------------------------------------------- situação
# Ordem do fluxo: Qualidade → TSI → RASTREL → Expedição
SITUACOES = [
    "QUALIDADE PENDENTE",
    "LIBERADO PARA TSI",
    "EM TSI",
    "AGUARDANDO RASTREL",
    "RASTREANDO",
    "PRONTO",
    "INDETERMINADO",
]

# Classe da Qualidade → aprovação (mesma regra do dashboard da Qualidade:
# aprovados = A + B; condicionais = C e BV; reprovado = D; X = pendente).
APROVACAO_POR_CLASSE = {
    "A": "APROVADO", "B": "APROVADO",
    "C": "CONDICIONAL", "BV": "CONDICIONAL",
    "D": "REPROVADO", "X": "PENDENTE",
}


# ---------------------------------------------------------------- normalização

def codigo_lote(bruto):
    """Código do lote como chave de comparação: maiúsculas, sem espaços,
    sem ponto/traço sobrando no fim. Ex.: ' 26s35b. ' → '26S35B'."""
    s = str(bruto or "").strip().upper()
    s = re.sub(r"\s+", "", s)
    s = re.sub(r"[^A-Z0-9/_-]+$", "", s)   # pontuação no fim (digitação)
    s = re.sub(r"^[^A-Z0-9]+", "", s)
    return s


def montar_lot_id(safra, lot_code):
    seguro = re.sub(r"[^A-Za-z0-9_-]+", "-", lot_code).strip("-")
    return f"{safra}_{seguro}" if seguro else None


def _sem_acento(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


# ---------------------------------------------------------------- identidade SAFRA + CULTURA + LOTE
# REGRA ÚNICA — idêntica a montarIdLote()/normalizarCultura()/safraDeLeitura()
# /culturaDeLeitura() do TSI (estoquetsi/index.html) e do RASTREL.

def normalizar_cultura(cultura):
    """'Aveia Branca' → 'AVEIA_BRANCA'; 'Trigo' → 'TRIGO'. Seguro para ID."""
    s = _sem_acento(str(cultura or "").strip().upper())
    return re.sub(r"[^A-Z0-9]+", "_", s).strip("_")


def safra_de_leitura(safra):
    """Safra de um registro, só para LEITURA: vazia ou desconhecida → SOJA2526.
    (Ordens/bags antigos não têm safra; nada é regravado.)"""
    s = str(safra or "").strip().upper()
    return s if s in SAFRAS else SAFRA_VERAO


def safra_informada(safra):
    return str(safra or "").strip().upper() in SAFRAS


def cultura_de_leitura(cultura, safra):
    """Nome da cultura para LEITURA: Verão → sempre 'Soja'; Inverno → o nome
    canônico ('trigo' → 'Trigo'); vazio no Inverno → ''."""
    safra = safra_de_leitura(safra)
    if safra.startswith("SOJA"):
        return CULTURA_SOJA
    n = normalizar_cultura(cultura)
    for c in SAFRAS[safra]["culturas"]:
        if normalizar_cultura(c) == n:
            return c
    return str(cultura or "").strip()


_ARTEFATO_DECIMAL = re.compile(r"^(\d+)\.0$")


def codigo_lote_inverno(code):
    """Código do Inverno sem o ".0" que a planilha numérica deixava: um código
    só de dígitos seguido de ".0" ("226001.0") é o número 226001 lido como
    decimal pelo robô antigo → "226001". Qualquer outro sufixo é preservado
    ("226001A", "27T90", "226001.5", "PGWS226002"). Só o Inverno usa, e só na
    leitura da Qualidade e na identidade de documentos antigos: montar_id_lote
    (mesma regra do TSI e do RASTREL) não muda."""
    m = _ARTEFATO_DECIMAL.match(code or "")
    return m.group(1) if m else code


def montar_id_lote(safra, cultura, lote):
    """Identificador estável do lote: SAFRA + CULTURA + LOTE.
      Verão (SOJA…)  → SOJA2526_26S133C          (ID histórico preservado)
      Inverno        → INV2626_TRIGO_99QQ001
      Inverno sem cultura informada → INV2626_SEMCULTURA_99QQ001"""
    code = codigo_lote(lote)
    seguro = re.sub(r"[^A-Za-z0-9_-]+", "-", code).strip("-")
    if not seguro:
        return None
    safra = safra_de_leitura(safra)
    if safra.startswith("SOJA"):
        return f"{safra}_{seguro}"
    return f"{safra}_{normalizar_cultura(cultura) or SEM_CULTURA}_{seguro}"


def cultivar_canonica(nome, apelidos):
    """Nome da cultivar comparável entre módulos.
    'Zeus', '55I57RSF IPRO — Zeus', '56IX58RSF I2X (TITANIUM)' → código."""
    if not nome:
        return ""
    s = str(nome).strip()
    s = s.split("—")[0].split(" - ")[0]
    s = re.sub(r"\(.*?\)", "", s)
    s = _sem_acento(re.sub(r"\s+", " ", s).strip().upper())
    if s in apelidos:
        return apelidos[s]
    return s.replace(" ", "")


def montar_apelidos(cv_meta):
    """{'ZEUS': '55I57RSFIPRO', '55I57RSF IPRO': '55I57RSFIPRO', ...}"""
    ap = {}
    for codigo, info in (cv_meta or {}).items():
        canon = _sem_acento(codigo.upper()).replace(" ", "")
        ap[_sem_acento(codigo.upper().strip())] = canon
        nome = (info or {}).get("nome")
        if nome:
            ap[_sem_acento(nome.upper().strip())] = canon
    return ap


def montar_codigos(cv_meta):
    """{'55I57RSFIPRO': '55I57RSF IPRO', ...} — código da cultivar como a
    Qualidade escreve, para lotes cuja cultivar veio do TSI/RASTREL ('Zeus')."""
    return {_sem_acento(c.upper()).replace(" ", ""): c for c in (cv_meta or {})}


def montar_nomes(cv_meta):
    """{'55I57RSFIPRO': 'Zeus', ...} — nome comercial para a busca."""
    return {_sem_acento(c.upper()).replace(" ", ""): (i or {}).get("nome")
            for c, i in (cv_meta or {}).items() if (i or {}).get("nome")}


def _num(v):
    try:
        if v is None or v == "":
            return None
        f = float(str(v).replace(",", "."))
        return None if f != f else f
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- resumos por módulo

# Status de qualidade do Inverno: a MESMA função da tela (index.html → invStatusQualidade), via Node,
# a partir de germinação, vigor e pureza (o antigo "status" do robô, só germinação ≥ 90%, não é usado).
# Sem Node ou com erro, o lote fica PENDENTE: nunca é aprovado por falta de cálculo.
_STATUS_INVERNO_JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "status_qualidade_inverno.mjs")
_STATUS_INVERNO_MAPA = {"Aprovado": "APROVADO", "Condicional": "CONDICIONAL", "Reprovado": "REPROVADO"}


def status_qualidade_inverno(lotes):
    """Lista de {"status", "motivo"} (ou None, se o cálculo falhar), na ordem de `lotes`."""
    lotes = list(lotes or [])
    if not lotes:
        return []
    try:
        r = subprocess.run(["node", _STATUS_INVERNO_JS], input=json.dumps(lotes, ensure_ascii=False, default=str),
                           capture_output=True, text=True, timeout=120, check=True)
        out = json.loads(r.stdout)
        if isinstance(out, list) and len(out) == len(lotes):
            return out
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    print("  aviso: status de qualidade do Inverno indisponível (Node) — lotes ficam pendentes", file=sys.stderr)
    return [None] * len(lotes)


COLECAO_IDENT_DOSN = "qualidade_identificacoes"


def ler_identificacoes_dosn(cliente):
    """{lotId: documento} da identificação complementar da DOSN (só leitura). Falha → {} (segue sem ela)."""
    db = getattr(cliente, "db", None)   # conector do seedmax_dados (Firestore); pasta local → sem identificações
    if db is None:
        return {}
    try:
        docs = {}
        for d in db.collection(COLECAO_IDENT_DOSN).stream():
            x = d.to_dict() or {}
            ts = x.get("atualizadoEm")
            if hasattr(ts, "isoformat"):
                x["atualizadoEm"] = ts.isoformat()
            docs[d.id] = x
        return docs
    except Exception as e:  # noqa: BLE001 — leitura opcional
        print(f"  aviso: identificações da DOSN indisponíveis ({type(e).__name__}) — status sem elas", file=sys.stderr)
        return {}


def anexar_identificacoes_dosn(dados, ident):
    """Anexa a identificação ao lote (só em memória), pela chave lotId dos dados, como a tela faz."""
    n = 0
    for nome in ("LOTS_INVERNO", "LOTS_SERVICO_INVERNO"):
        for x in dados.get(nome) or []:
            d = ident.get(x.get("lotId")) if isinstance(x, dict) else None
            if d:
                x["identDosn"] = d
                n += 1
    return n


def _aprovacao_inverno(texto):
    t = _sem_acento(str(texto or "").strip().upper())
    if t.startswith("APROVAD"):
        return "APROVADO"
    if t.startswith("REPROVAD"):
        return "REPROVADO"
    return "PENDENTE"


def resumir_qualidade(dados):
    """{lotId: resumo} a partir dos conjuntos da Qualidade:
    Verão  — LOTS e LOTES_COMPRADOS (lotId = SOJA2526_<lote>, como antes);
    Inverno — LOTS_INVERNO e LOTES_COMPRADOS_INVERNO (lotId = INV2626_<CULTURA>_<lote>)."""
    out = {}
    for fonte, lista in (("producao", dados.get("LOTS")), ("comprado", dados.get("LOTES_COMPRADOS"))):
        for x in lista or []:
            code = codigo_lote(x.get("lote"))
            if not code:
                continue
            lid = montar_id_lote(SAFRA_VERAO, CULTURA_SOJA, code)
            if fonte == "producao":
                classe = (x.get("ranking") or "").strip().upper() or None
                aprov = APROVACAO_POR_CLASSE.get(classe, "PENDENTE")
                rotulo = x.get("status")
                categoria = x.get("categoria")
            else:
                st = (x.get("status") or "").strip().upper()
                classe = None
                aprov = "APROVADO" if st == "APROVADO" else "PENDENTE"
                rotulo = x.get("status") or "sem status"
                categoria = x.get("categoria_reembalado") or x.get("categoria_origem")
            vistos = (out.get(lid) or {}).get("codigosOriginais", set()) | {str(x.get("lote"))}
            out[lid] = {
                "lotCode": code, "safra": SAFRA_VERAO, "cultura": CULTURA_SOJA,
                "fonte": fonte,
                "codigoOriginal": x.get("lote"),
                "codigosOriginais": vistos,
                "cultivar": x.get("cultivar"),
                "categoria": categoria,
                "peneira": x.get("peneira"),
                "pms": _num(x.get("pms_etq")),
                "bags": _num(x.get("bags")),
                "kg": _num(x.get("kg")),
                "pesoBag": _num(x.get("peso_bag")),
                "classe": classe,
                "rotulo": rotulo,
                "status": aprov,
                # resultado OFICIAL primeiro; sem oficial, o interno (rolo de papel / E.A.)
                **_oficial_primeiro(x, "germ", "germ_oficial", "germ"),
                **_oficial_primeiro(x, "vigor", "vigor_oficial", "vigor"),
            }
    # ---- Inverno (safra INV2626): cada lote traz a própria cultura
    for fonte, lista in (("producao", dados.get("LOTS_INVERNO")),
                         ("comprado", dados.get("LOTES_COMPRADOS_INVERNO"))):
        calc = status_qualidade_inverno(lista) if fonte == "producao" else [None] * len(lista or [])
        for x, sq in zip(lista or [], calc):
            bruto = x.get("lote") or x.get("lote_origem")
            code = codigo_lote_inverno(codigo_lote(bruto))
            if not code:
                continue
            cultura = cultura_de_leitura(x.get("cultura"), SAFRA_INVERNO)
            lid = montar_id_lote(SAFRA_INVERNO, cultura, code)
            if fonte == "producao":
                st = (sq or {}).get("status")
                rotulo = (st + " — " + sq.get("motivo", "")) if st else "status de qualidade indisponível"
                status = _STATUS_INVERNO_MAPA.get(st, "PENDENTE")
            else:   # comprados: situação informada na planilha de compra (sem alteração)
                st = x.get("situacao") or x.get("status")
                rotulo, status = st or "sem status", _aprovacao_inverno(st)
            vistos = (out.get(lid) or {}).get("codigosOriginais", set()) | {str(bruto)}
            out[lid] = {
                "lotCode": code, "safra": SAFRA_INVERNO, "cultura": cultura,
                "fonte": fonte,
                "codigoOriginal": bruto,
                "codigosOriginais": vistos,
                "cultivar": x.get("cultivar"),
                "categoria": x.get("categoria"),
                "peneira": x.get("peneira"),
                "pms": _num(x.get("pms_etq") or x.get("pms")),
                "bags": _num(x.get("bags")),
                "kg": _num(x.get("kg")),
                "pesoBag": _num(x.get("peso_bag")),
                "classe": None,
                "rotulo": rotulo,
                "status": status,
                # o robô já grava germinacao/vigor com o OFICIAL primeiro; aqui só se registra a fonte
                "germ": _num(x.get("germinacao")),
                "vigor": _num(x.get("vigor")),
                "germFonte": _fonte_inverno(x, "germinacao"),
                "vigorFonte": _fonte_inverno(x, "vigor"),
            }
    return out


def _oficial_primeiro(x, destino, campo_oficial, campo_interno):
    """{destino: valor, destino+"Fonte": "oficial"|"interno"|None} — o resultado oficial
    tem prioridade; sem ele, o interno. Os campos originais da Qualidade não mudam."""
    of, it = _num(x.get(campo_oficial)), _num(x.get(campo_interno))
    if of is not None:
        return {destino: of, destino + "Fonte": "oficial"}
    if it is not None:
        return {destino: it, destino + "Fonte": "interno"}
    return {destino: None, destino + "Fonte": None}


def _fonte_inverno(x, campo):
    """"oficial" quando há coluna OFICIAL do parâmetro com número em analises (é ela que o robô
    grava em germinacao/vigor); "interno" quando só há resultado não oficial; None sem resultado."""
    if _num(x.get(campo)) is None:
        return None
    for nome, valor in (x.get("analises") or {}).items():
        n = " ".join(_sem_acento(str(nome)).upper().split())
        if "OFICIAL" not in n or _num(valor) is None or re.search(r"TETRAZ|\bTZ\b", n):
            continue
        eh_vigor = bool(re.search(r"VIGOR|ENVELHECIMENTO ACELERADO|\bE\.\s?A\b\.?|\bEA\b", n))
        eh_germ = not eh_vigor and (bool(re.search(r"GERMIN|\bGER\b", n)) or n == "OFICIAL AMBEV")
        if (campo == "vigor" and eh_vigor) or (campo == "germinacao" and eh_germ):
            return "oficial"
    return "interno"


def resumir_tsi(ordens):
    """ordens = lista de documentos de lotesTratamento (dicts, com 'id').
    Só ordens que informam o lote de semente (lotesDetalhe) entram no
    vínculo. Desde nov/2026 o TSI exige o lote em toda ordem nova e grava em
    cada linha sourceLotCode/sourceLotId e treatedLotCode/treatedLotId
    (SAFRA_LOTE); quando existem, são usados no lugar de origem/destino.
    Safra/cultura da ORDEM (ordens antigas sem esses campos → SOJA2526/Soja)
    entram na identidade: o mesmo lote em outra cultura é outro lote.
    Devolve ({lotId: resumo}, estatísticas)."""
    out = {}
    est = {"ordens": 0, "ordensComLote": 0, "ordensSemLote": 0, "linhasDeLote": 0, "linhasComLotId": 0,
           "lotePendente": 0, "safras": {}, "culturas": {}}
    for o in ordens or []:
        est["ordens"] += 1
        linhas = o.get("lotesDetalhe") or []
        if o.get("safra"):
            est["safras"][o["safra"]] = est["safras"].get(o["safra"], 0) + 1
        if not linhas:
            est["ordensSemLote"] += 1
            if o.get("status") == "aberta":
                est["lotePendente"] += 1   # importada sem lote: o TSI só deixa fechar depois de informar
            continue
        est["ordensComLote"] += 1
        safra = safra_de_leitura(o.get("safra"))
        cultura = cultura_de_leitura(o.get("cultura"), safra)
        chave_c = safra + "/" + (cultura or SEM_CULTURA)
        est["culturas"][chave_c] = est["culturas"].get(chave_c, 0) + 1
        # No TSI, ordem "aberta" = importada/em tratamento; "fechada" ou sem
        # status (ordens antigas) = concluída e já baixou o estoque.
        concluida = (o.get("status") != "aberta")
        for l in linhas:
            est["linhasDeLote"] += 1
            src = codigo_lote(l.get("sourceLotCode") or l.get("origem"))
            dst = codigo_lote(l.get("treatedLotCode") or l.get("destino")) or src
            if not src:
                continue
            if l.get("sourceLotId"):
                est["linhasComLotId"] += 1
            lid = montar_id_lote(safra, cultura, src)
            r = out.setdefault(lid, {"lotCode": src, "safra": safra, "cultura": cultura,
                                     "safraInformada": False,
                                     "ordens": [], "codigosOriginais": set(), "destinos": set(),
                                     "idsDeclarados": set(), "tratadosDeclarados": set(),
                                     "cultivares": set(), "pms": set(), "pesosBag": set(), "qtdOrigem": 0.0,
                                     "qtdDestino": 0.0, "kg": 0.0, "concluidas": 0, "abertas": 0})
            r["safraInformada"] = r["safraInformada"] or safra_informada(o.get("safra"))
            r["codigosOriginais"].add(str(l.get("origem")))
            r["destinos"].add(dst)
            if l.get("sourceLotId"):
                r["idsDeclarados"].add(str(l.get("sourceLotId")))
            if l.get("treatedLotId"):
                r["tratadosDeclarados"].add(str(l.get("treatedLotId")))
            r["cultivares"].add((o.get("cultivar") or "").strip())
            if _num(l.get("pms")) is not None:
                r["pms"].add(_num(l.get("pms")))
            if _num(l.get("pesoBag")) and _num(l.get("qtdOrigem")) == _num(l.get("qtdDestino")):
                r["pesosBag"].add(_num(l.get("pesoBag")))  # só bags não reembalados
            r["qtdOrigem"] += _num(l.get("qtdOrigem")) or 0
            r["qtdDestino"] += _num(l.get("qtdDestino")) or 0
            r["kg"] += _num(l.get("kg")) or 0
            r["ordens"].append({
                "ordem": str(o.get("numeroLote") or o.get("id") or ""),
                "status": "CONCLUÍDA" if concluida else "EM ANDAMENTO",
                "data": o.get("data"),
                "receita": o.get("receitaNome"),
                "sourceLotCode": src, "treatedLotCode": dst,
                "sourceLotId": l.get("sourceLotId"), "treatedLotId": l.get("treatedLotId"),
                "qtdOrigem": _num(l.get("qtdOrigem")), "qtdDestino": _num(l.get("qtdDestino")),
                "unidade": l.get("unidade"), "kg": _num(l.get("kg")), "pms": _num(l.get("pms")),
            })
            if concluida:
                r["concluidas"] += 1
            else:
                r["abertas"] += 1
    return out, est


def resumir_rastrel(bags):
    """bags = lista de documentos da coleção bags. Devolve {lotId: resumo}.
    Bag antigo sem safra/cultura → SOJA2526/Soja (só na leitura)."""
    out = {}
    for b in bags or []:
        code = codigo_lote(b.get("lote"))
        if not code:
            continue
        safra = safra_de_leitura(b.get("safra"))
        cultura = cultura_de_leitura(b.get("cultura"), safra)
        lid = montar_id_lote(safra, cultura, code)
        r = out.setdefault(lid, {"lotCode": code, "safra": safra, "cultura": cultura,
                                 "safraInformada": False, "bags": 0, "tags": 0, "kg": 0.0, "expedidos": 0, "industria": 0, "emEstoque": 0,
                                  "codigosOriginais": set(), "cultivares": {}, "categorias": {},
                                  "peneiras": {}, "tratamentos": {}, "status": {}})
        r["bags"] += 1
        r["safraInformada"] = r["safraInformada"] or safra_informada(b.get("safra"))
        if b.get("epc"):
            r["tags"] += 1
        r["kg"] += _num(b.get("peso_kg")) or 0
        st = (b.get("status") or "").strip()
        if st == "expedido":
            r["expedidos"] += 1
        elif st == "industria":           # saída para a indústria (RASTREL): não é expedição
            r["industria"] += 1
        elif st == "em_estoque":
            r["emEstoque"] += 1
        r["codigosOriginais"].add(str(b.get("lote")))
        for campo, valor in (("cultivares", b.get("cultivar_nome")), ("categorias", b.get("categoria")),
                             ("peneiras", b.get("peneira")), ("tratamentos", b.get("tratamento")),
                             ("status", st)):
            v = (str(valor).strip() if valor is not None else "") or "—"
            r[campo][v] = r[campo].get(v, 0) + 1
    return out


# ---------------------------------------------------------------- sacaria (RASTREL, sacas SC)
# Pilhas e paletes de sacas (coleção sacaria) e o histórico (sacaria_movs). A sacaria não grava
# safra: o lote é casado pelo CÓDIGO com o lote que já existe na Qualidade/TSI/bags (um só
# candidato); sem correspondência, a espécie decide (Soja → Verão; Trigo, Aveia… → Inverno).
ESPECIE_SOJA = {"", "SOJA"}


def indice_codigos(*fontes):
    """{lotCode: {lotId, ...}} a partir dos resumos já montados (Qualidade, TSI, bags)."""
    idx = {}
    for fonte in fontes:
        for lid, x in (fonte or {}).items():
            idx.setdefault(x["lotCode"], set()).add(lid)
    return idx


def lot_id_sacaria(code, especie, conhecidos):
    """(lotId, presumido). Um só lote conhecido com o código → ele; vários → o da safra da espécie."""
    soja = _sem_acento(str(especie or "").strip().upper()) in ESPECIE_SOJA
    cands = sorted((conhecidos or {}).get(code) or [])
    if len(cands) > 1:
        cands = [c for c in cands if c.startswith("SOJA") == soja]
    if len(cands) == 1:
        return cands[0], False
    if soja:
        return montar_id_lote(SAFRA_VERAO, CULTURA_SOJA, code), True
    return montar_id_lote(SAFRA_INVERNO, cultura_de_leitura(especie, SAFRA_INVERNO), code), True


def resumir_sacaria(sacaria, movs, conhecidos=None):
    """sacaria = documentos de sacaria (pilhas/paletes); movs = sacaria_movs. Devolve {lotId: resumo}.
    Saídas por destino já descontam os estornos (o estorno repete o destino da saída)."""
    out, lote_da = {}, {}
    for d in sacaria or []:
        code = codigo_lote(d.get("lote"))
        if not code:
            continue
        lid, presumido = lot_id_sacaria(code, d.get("especie"), conhecidos)
        lote_da[d.get("id")] = lid
        soja = lid.startswith("SOJA")
        r = out.setdefault(lid, {"lotCode": code, "safra": SAFRA_VERAO if soja else SAFRA_INVERNO,
                                 "cultura": CULTURA_SOJA if soja else cultura_de_leitura(d.get("especie"), SAFRA_INVERNO),
                                 "safraInformada": False, "lotIdPresumido": presumido,
                                 "pilhas": 0, "paletes": 0, "esgotadas": 0, "emEstoqueSC": 0, "entradaSC": 0,
                                 "saidasSC": {}, "estornadoSC": 0, "correcoes": 0, "ocs": set(),
                                 "cultivares": {}, "tratamentos": {}})
        r["lotIdPresumido"] = r["lotIdPresumido"] and presumido
        r["paletes" if d.get("tipo") == "palete" else "pilhas"] += 1
        saldo = int(_num(d.get("saldo_sc")) or 0)
        r["emEstoqueSC"] += saldo
        r["entradaSC"] += int(_num(d.get("inicial_sc")) or 0)
        if d.get("status") == "esgotado" or saldo == 0:
            r["esgotadas"] += 1
        for campo, valor in (("cultivares", d.get("cultivar")), ("tratamentos", d.get("tratamento"))):
            v = (str(valor).strip() if valor is not None else "") or "—"
            r[campo][v] = r[campo].get(v, 0) + 1
    estornadas = {m.get("estorna_mov") for m in movs or [] if m.get("tipo") == "estorno"}
    for m in movs or []:
        r = out.get(lote_da.get(m.get("sacaria_id")))
        if not r:
            continue
        q = int(_num(m.get("qtd_sc")) or 0)
        destino = (str(m.get("destino") or "").strip()) or "Sem destino"
        if m.get("tipo") == "saida":
            r["saidasSC"][destino] = r["saidasSC"].get(destino, 0) + q
            if m.get("numero_oc") and m.get("id") not in estornadas:
                r["ocs"].add(str(m["numero_oc"]))
        elif m.get("tipo") == "estorno":
            r["saidasSC"][destino] = r["saidasSC"].get(destino, 0) - q
            r["estornadoSC"] += q
        elif m.get("tipo") == "correcao":
            r["correcoes"] += 1
    for r in out.values():
        r["saidasSC"] = {k: v for k, v in sorted(r["saidasSC"].items()) if v}
        r["expedidoSC"] = r["saidasSC"].get("Expedição", 0)
        r["industriaSC"] = r["saidasSC"].get("Indústria", 0)
        r["ocs"] = sorted(r["ocs"], key=lambda o: (len(o), o))
    return out


def _bloco_sacaria(s):
    return {k: s[k] for k in ("pilhas", "paletes", "esgotadas", "emEstoqueSC", "entradaSC", "saidasSC", "expedidoSC",
                              "industriaSC", "estornadoSC", "correcoes", "ocs", "cultivares", "tratamentos", "lotIdPresumido")}


def _etapa_expedicao_sacaria(s):
    exp, ind, est = s["expedidoSC"], s["industriaSC"], s["emEstoqueSC"]
    outras = sum(v for k, v in s["saidasSC"].items() if k not in ("Expedição", "Indústria"))
    if not exp and not ind:
        return _etapa("PENDENTE", f"Nenhuma saca expedida; {est} SC em estoque" + (f" ({outras} SC para outros destinos)" if outras else "") + ".")
    if est:
        return _etapa("EM_ANDAMENTO", f"{exp} SC expedidas" + (f", {ind} SC para a indústria" if ind else "") + f"; {est} SC em estoque.")
    if exp and ind:
        return _etapa("MISTO", f"Destinação mista: {exp} SC expedidas e {ind} SC para a indústria; sem saldo em estoque.")
    if ind:
        return _etapa("INDUSTRIA", f"{ind} SC destinadas à indústria; nenhuma expedida.")
    return _etapa("CONCLUIDO", f"{exp} SC expedidas.")


# ---------------------------------------------------------------- consolidação

def _unico(d):
    """valor quando há um só; None se vazio; lista se vários."""
    chaves = [k for k in d if k and k != "—"]
    return chaves[0] if len(chaves) == 1 else (None if not chaves else sorted(chaves))


def _situacao(q, t, r, tsi_conectado, rastrel_conectado):
    """(situação, motivo). Só afirma o que os dados permitem."""
    if not q:
        return "INDETERMINADO", "Lote não encontrado na Gestão de Qualidade."
    if q["status"] != "APROVADO":
        if t or r:
            return "INDETERMINADO", ("Qualidade não aprovada (" + q["status"].lower() +
                                     "), mas o lote já aparece no " + ("TSI" if t else "RASTREL") + ".")
        return "QUALIDADE PENDENTE", "Qualidade " + q["status"].lower() + "."
    # aprovado na Qualidade
    if not tsi_conectado:
        return "INDETERMINADO", "TSI ainda não conectado à Central."
    if t and t["abertas"]:
        return "EM TSI", "Ordem de tratamento em andamento."
    if not t:
        if not rastrel_conectado:
            return "INDETERMINADO", "TSI sem ordem com este lote; RASTREL ainda não conectado à Central."
        if r:
            return "INDETERMINADO", ("Bags no RASTREL, mas nenhuma ordem do TSI informa este lote "
                                     "(as ordens antigas do TSI não registram o lote de semente).")
        return "LIBERADO PARA TSI", ("Aprovado na Qualidade; nenhuma ordem do TSI registra este lote. "
                                     "Atenção: ordens antigas do TSI não informam o lote.")
    # TSI concluído
    if not rastrel_conectado:
        return "INDETERMINADO", "TSI concluído; RASTREL ainda não conectado à Central."
    previstos = q.get("bags")
    tags = r["tags"] if r else 0
    if tags == 0:
        return "AGUARDANDO RASTREL", "TSI concluído; nenhum bag com tag no RASTREL."
    if not previstos:
        return "INDETERMINADO", "TSI concluído e bags no RASTREL, mas a Qualidade não informa quantos bags são previstos."
    if tags < previstos:
        return "RASTREANDO", f"{tags} de {int(previstos)} bags previstos com tag."
    return "PRONTO", f"TSI concluído e {tags} de {int(previstos)} bags com tag."


# Níveis de alerta (Central V2):
#   DIVERGENCIA — dois módulos informam dados incompatíveis (ou o lote andou
#                 com a Qualidade indicando reprovação);
#   AVISO       — merece atenção, mas não é necessariamente erro;
#   PENDENCIA   — só falta informação para concluir o fluxo (pendência
#                 informacional; ex.: aprovado sem ordem TSI identificada).
NIVEIS = ("DIVERGENCIA", "AVISO", "PENDENCIA")


def _diverg(lista, campo, texto, nivel="DIVERGENCIA", codigo=None, **valores):
    """Registra um alerta. 'tipo' é mantido por compatibilidade com a tela
    antiga: 'divergencia' só para o nível DIVERGENCIA; o resto é 'aviso'."""
    assert nivel in NIVEIS
    lista.append(dict({"campo": campo, "codigo": codigo or campo, "nivel": nivel,
                       "tipo": "divergencia" if nivel == "DIVERGENCIA" else "aviso", "texto": texto},
                      **{k: v for k, v in valores.items() if v is not None}))


def _etapa(estado, texto):
    assert estado in ("CONCLUIDO", "EM_ANDAMENTO", "PENDENTE", "INDETERMINADO", "INDUSTRIA", "MISTO")
    return {"estado": estado, "texto": texto}


def _etapa_expedicao(r, previstos):
    """Expedição e Indústria são saídas diferentes do lote (RASTREL: status 'expedido'
    e 'industria'). Só bag expedido conta como expedição; lote que saiu todo para a
    indústria fica INDUSTRIA ("Destinado à Indústria"), nunca CONCLUIDO ("Concluído — Expedição"). Parte expedida e
    parte na indústria, sem saldo: MISTO ("Concluído — Destinação mista"), que também
    não conta como expedido por completo. Com saída iniciada (expedição ou indústria) e
    bags ainda em estoque: EM_ANDAMENTO."""
    exp, ind = r["expedidos"], r.get("industria", 0)
    meta = int(previstos) if previstos and previstos > r["bags"] else r["bags"]
    txt_ind = f" · {ind} destinado(s) à indústria" if ind else ""
    if exp == 0 and ind == 0:
        return _etapa("PENDENTE", f"Nenhum bag expedido ({r['emEstoque']} em estoque).")
    if exp == 0:
        if ind >= meta:
            return _etapa("INDUSTRIA", f"{ind} bags destinados à indústria; nenhum expedido.")
        # parte já destinada à indústria e o resto ainda em estoque: destinação em andamento
        return _etapa("EM_ANDAMENTO", f"Nenhum bag expedido{txt_ind} ({r['emEstoque']} em estoque).")
    if exp + ind >= meta:
        if ind:
            return _etapa("MISTO", f"Destinação mista: {exp} bags expedidos e {ind} destinados à indústria; sem saldo em estoque.")
        return _etapa("CONCLUIDO", f"{exp} bags expedidos.")
    return _etapa("EM_ANDAMENTO", f"{exp} de {meta - ind} bags expedidos{txt_ind}.")


def _etapas(q, t, r, tsi_conectado, rastrel_conectado):
    """Linha do tempo Qualidade → TSI → RASTREL → Expedição.
    Só usa evidência da própria etapa: uma etapa NUNCA é dada como concluída
    porque uma etapa posterior existe."""
    # Qualidade
    if not q:
        eq = _etapa("INDETERMINADO", "Lote não encontrado na Gestão de Qualidade.")
    elif q["status"] == "APROVADO":
        eq = _etapa("CONCLUIDO", "Aprovado" + (f" (classe {q['classe']})" if q.get("classe") else "") + ".")
    elif q["status"] == "REPROVADO":
        eq = _etapa("PENDENTE", "Reprovado — não liberado.")
    else:
        eq = _etapa("PENDENTE", ("Condicional" if q["status"] == "CONDICIONAL" else "Em análise / sem aprovação") + ".")
    # TSI
    if not tsi_conectado:
        et = _etapa("INDETERMINADO", "TSI não conectado à Central.")
    elif t and t["abertas"]:
        et = _etapa("EM_ANDAMENTO", f"{t['abertas']} ordem(ns) aberta(s) com este lote.")
    elif t:
        et = _etapa("CONCLUIDO", f"{t['concluidas']} ordem(ns) concluída(s) com este lote.")
    elif not q:
        et = _etapa("INDETERMINADO", "Lote fora da Qualidade e sem ordem TSI que o informe.")
    elif r:
        et = _etapa("INDETERMINADO", "Há bags no RASTREL, mas nenhuma ordem TSI informa este lote "
                                     "(ordens antigas do TSI não registram o lote).")
    elif q["status"] == "APROVADO":
        et = _etapa("PENDENTE", "Aprovado; nenhuma ordem TSI identificada ainda.")
    else:
        et = _etapa("PENDENTE", "Aguardando liberação da Qualidade.")
    # RASTREL
    previstos = q.get("bags") if q else None
    if not rastrel_conectado:
        er = _etapa("INDETERMINADO", "RASTREL não conectado à Central.")
    elif r:
        if previstos and r["tags"] >= previstos:
            er = _etapa("CONCLUIDO", f"{r['tags']} de {int(previstos)} bags previstos com tag.")
        elif previstos:
            er = _etapa("EM_ANDAMENTO", f"{r['tags']} de {int(previstos)} bags previstos com tag.")
        else:
            er = _etapa("INDETERMINADO", f"{r['tags']} bags com tag; a Qualidade não informa os bags previstos.")
    elif t and not t["abertas"]:
        er = _etapa("PENDENTE", "TSI concluído; nenhum bag no RASTREL ainda.")
    else:
        er = _etapa("PENDENTE", "Nenhum bag deste lote no RASTREL.")
    # Expedição (só o que o RASTREL informa sobre bags expedidos)
    if not rastrel_conectado:
        ee = _etapa("INDETERMINADO", "RASTREL não conectado à Central.")
    elif not r:
        ee = _etapa("PENDENTE", "Sem bags no RASTREL.")
    else:
        ee = _etapa_expedicao(r, previstos)
    return {"qualidade": eq, "tsi": et, "rastrel": er, "expedicao": ee}


def vincular_beneficiamento_inverno(qualidade, benef_inverno):
    """Liga cada lote de BENEF_INVERNO ao lote JÁ EXISTENTE da Qualidade com a
    MESMA identidade INV2626_<CULTURA>_<LOTE>. Nunca cria lote novo nem lotId
    novo: beneficiamento é informação do lote, não identidade.
    Devolve (vinculados, sem_lote) — sem_lote = lotIds do beneficiamento que
    ainda não existem na Qualidade (ficam fora da Central, só no relatório)."""
    vinculados, sem_lote = [], []
    for c in benef_inverno or []:
        for d in c.get("detail") or []:
            code = codigo_lote(d.get("lote"))
            if not code:
                continue
            cultura = cultura_de_leitura(d.get("cultura") or c.get("cultura"), SAFRA_INVERNO)
            lid = montar_id_lote(SAFRA_INVERNO, cultura, code)
            if d.get("lotId") and d["lotId"] != lid:
                raise SystemExit(f"ERRO: BENEF_INVERNO traz lotId {d['lotId']} diferente da regra ({lid})")
            alvo = qualidade.get(lid)
            if alvo is None:
                sem_lote.append(lid)
                continue
            b = alvo.setdefault("beneficiamento", {"bags": 0, "kg": 0, "localizacoes": [], "observacoes": []})
            b["bags"] += _num(d.get("bags")) or 0
            b["kg"] += _num(d.get("kg")) or 0
            for campo, chave in (("localizacoes", "localizacao"), ("observacoes", "observacoes")):
                if d.get(chave) and d[chave] not in b[campo]:
                    b[campo].append(d[chave])
            b["embalagem"] = d.get("embalagem")
            b["categoria"] = d.get("categoria")
            b["peneira"] = d.get("peneira")
            vinculados.append(lid)
    return sorted(set(vinculados)), sorted(set(sem_lote))


def consolidar(qualidade, tsi, rastrel, apelidos, carimbo,
               tsi_conectado=True, rastrel_conectado=True, safra=SAFRA_ATIVA, nomes=None, codigos_cv=None, sacaria=None):
    """Junta os três resumos pela identidade SAFRA+CULTURA+LOTE → {lotId: documento}.
    As chaves dos resumos já SÃO o lotId (montar_id_lote). sacaria (opcional, RASTREL SC): o bloco
    'sacaria' só entra nos lotes que têm sacas — os demais documentos ficam idênticos (mesmo hash)."""
    chaves = set(qualidade) | set(tsi or {}) | set(rastrel or {}) | set(sacaria or {})
    docs = {}
    for lot_id in sorted(chaves):
        q = qualidade.get(lot_id)
        t = (tsi or {}).get(lot_id)
        r = (rastrel or {}).get(lot_id)
        sc = (sacaria or {}).get(lot_id)
        # Cadastro Mestre: a chave NÃO depende da fonte — o mesmo lote gera
        # sempre o mesmo lotId (o TSI e o RASTREL gravam o mesmo montarIdLote).
        ref = q or t or r or sc
        code = ref["lotCode"]
        crop = ref.get("safra") or safra
        cultura = ref.get("cultura") or ""
        div = []

        # ---- lote: código digitado diferente da forma padrão
        originais = set()
        if q:
            originais |= q.get("codigosOriginais") or {str(q["codigoOriginal"])}
        if t:
            originais |= t["codigosOriginais"]
        if r:
            originais |= r["codigosOriginais"]
        estranhos = sorted(o for o in originais if o != code)
        if estranhos:
            _diverg(div, "lote", "Código escrito de forma diferente: " + ", ".join(repr(e) for e in estranhos),
                    nivel="AVISO", codigo="codigo_lote")

        # ---- cultivar
        cq = cultivar_canonica(q["cultivar"], apelidos) if q else None
        if r:
            cr = {cultivar_canonica(c, apelidos) for c in r["cultivares"] if c != "—"}
            if len(cr) > 1:
                _diverg(div, "cultivar", "RASTREL tem mais de uma cultivar no mesmo lote",
                        rastrel=sorted(r["cultivares"]))
            elif cq and cr and cq not in cr:
                _diverg(div, "cultivar", "Cultivar diferente entre Qualidade e RASTREL",
                        qualidade=q["cultivar"], rastrel=sorted(r["cultivares"]))
        if t:
            ct = {cultivar_canonica(c, apelidos) for c in t["cultivares"] if c}
            if cq and ct and cq not in ct:
                _diverg(div, "cultivar", "Cultivar diferente entre Qualidade e TSI",
                        qualidade=q["cultivar"], tsi=sorted(t["cultivares"]))

        # ---- categoria / peneira (RASTREL guarda por bag)
        if q and r:
            for campo, chave in (("categoria", "categorias"), ("peneira", "peneiras")):
                vr = _unico(r[chave])
                vq = q.get(campo)
                if isinstance(vr, list):
                    _diverg(div, campo, f"RASTREL tem mais de uma {campo} no mesmo lote", rastrel=vr)
                elif vr and vq and str(vr).upper() != str(vq).upper():
                    _diverg(div, campo, f"{campo.capitalize()} diferente entre Qualidade e RASTREL",
                            qualidade=vq, rastrel=vr)

        # ---- PMS (Qualidade × TSI)
        if q and t and q.get("pms") and t["pms"]:
            fora = sorted(p for p in t["pms"] if abs(p - q["pms"]) > 0.5)
            if fora:
                _diverg(div, "pms", "PMS do TSI diferente do PMS de etiqueta da Qualidade", codigo="pms",
                        qualidade=q["pms"], tsi=fora)

        # ---- bags
        if q and t and q.get("bags") and t["qtdOrigem"] and t["qtdOrigem"] > q["bags"] + 0.01:
            _diverg(div, "bags", "TSI tratou mais bags do que a Qualidade registra",
                    qualidade=q["bags"], tsi=round(t["qtdOrigem"], 2))
        if q and r and q.get("bags"):
            if r["bags"] > q["bags"]:
                _diverg(div, "bags", "RASTREL tem mais bags do que a Qualidade registra",
                        qualidade=q["bags"], rastrel=r["bags"])
        if r and r["tags"] < r["bags"]:
            _diverg(div, "tags", "Bags sem tag NFC no RASTREL", nivel="PENDENCIA", codigo="bags_sem_tag",
                    rastrel=f"{r['tags']} de {r['bags']}")
        if r and r["kg"] == 0 and r["bags"]:
            _diverg(div, "kg", "Bags do RASTREL sem peso", nivel="AVISO", codigo="bags_sem_peso", rastrel=r["bags"])
        elif q and r and q.get("pesoBag") and r["bags"]:
            medio = r["kg"] / r["bags"]
            if abs(medio - q["pesoBag"]) > 0.03 * q["pesoBag"]:
                _diverg(div, "kg", "Peso médio por bag do RASTREL diferente do peso por bag da Qualidade",
                        nivel="AVISO", codigo="peso_bag", qualidade=q["pesoBag"], rastrel=round(medio, 1))
        if q and t and q.get("pesoBag") and t["pesosBag"]:
            fora = sorted(p for p in t["pesosBag"] if abs(p - q["pesoBag"]) > 0.03 * q["pesoBag"])
            if fora:
                _diverg(div, "kg", "Peso por bag do TSI diferente do peso por bag da Qualidade",
                        nivel="AVISO", codigo="peso_bag", qualidade=q["pesoBag"], tsi=fora)
        if q and q["status"] != "APROVADO" and (t or r or sc):
            reprovado = q["status"] == "REPROVADO"
            _diverg(div, "qualidade", ("Lote movimentado com a Qualidade indicando reprovação" if reprovado
                                       else "Lote movimentado sem aprovação na Qualidade"),
                    nivel="DIVERGENCIA" if reprovado else "AVISO",
                    codigo="movimentado_reprovado" if reprovado else "movimentado_sem_aprovacao",
                    qualidade=q["status"], tsi=("tratado" if t else None),
                    rastrel=(", ".join(x for x in ((f"{r['bags']} bags" if r else ""),
                                                   (f"{sc['entradaSC']} SC em sacaria" if sc else "")) if x) or None))

        # ---- tratamento
        if r:
            trat = _unico(r["tratamentos"])
            if isinstance(trat, list):
                _diverg(div, "tratamento", "RASTREL tem mais de um tratamento no mesmo lote",
                        nivel="AVISO", codigo="multiplos_tratamentos", rastrel=trat)
            if not t and tsi_conectado and any(k != "—" for k in r["tratamentos"]):
                _diverg(div, "tratamento", "RASTREL indica tratamento, mas nenhuma ordem do TSI informa este lote",
                        nivel="AVISO", codigo="tratamento_sem_ordem",
                        rastrel=sorted(k for k in r["tratamentos"] if k != "—"))

        # ---- TSI: identificador gravado pelo próprio TSI (sourceLotId) × o da Central
        if t and t.get("idsDeclarados"):
            outros = sorted(i for i in t["idsDeclarados"] if i != lot_id)
            if outros:
                _diverg(div, "lotId", "O TSI registrou este lote com outro identificador; na Central é "
                        + lot_id + ("" if q else " (lote não encontrado na Qualidade)"),
                        nivel="AVISO", codigo="lotid_diferente", tsi=outros)

        # ---- TSI: origem/destino
        if t:
            dests = sorted(t["destinos"])
            treated = dests[0] if len(dests) == 1 else None
            if len(dests) > 1:
                _diverg(div, "tsi", "Um lote de origem gerou mais de um lote tratado",
                        nivel="AVISO", codigo="varios_lotes_tratados", tsi=dests)
        else:
            treated = None

        # ---- pendências informacionais (falta dado para concluir o fluxo; não é erro)
        if not q:
            _diverg(div, "qualidade", "Lote não encontrado na Gestão de Qualidade.",
                    nivel="PENDENCIA", codigo="fora_da_qualidade")
            # Cadastro Mestre: lote movimentado em outro módulo sem registro na Qualidade
            if r:
                _diverg(div, "qualidade", "Lote no RASTREL sem registro na Gestão de Qualidade.",
                        nivel="AVISO", codigo="rastrel_sem_qualidade", rastrel=f"{r['bags']} bags")
            elif sc:
                _diverg(div, "qualidade", "Sacas no RASTREL sem registro na Gestão de Qualidade.",
                        nivel="AVISO", codigo="rastrel_sem_qualidade",
                        rastrel=f"{sc['pilhas'] + sc['paletes']} pilha(s)/palete(s), {sc['entradaSC']} SC")
            if t:
                _diverg(div, "qualidade", "Lote no TSI sem registro na Gestão de Qualidade.",
                        nivel="AVISO", codigo="tsi_sem_qualidade",
                        tsi=sorted({o["ordem"] for o in t["ordens"]}))
        if q and q["status"] == "APROVADO" and tsi_conectado and not t:
            _diverg(div, "tsi", "Aprovado na Qualidade, mas nenhuma ordem TSI informa este lote.",
                    nivel="PENDENCIA", codigo="aprovado_sem_tsi")
        if r and not t and tsi_conectado:
            _diverg(div, "tsi", "Bags no RASTREL, mas nenhuma ordem TSI identificada para este lote.",
                    nivel="PENDENCIA", codigo="rastrel_sem_tsi")
        if t and not t["abertas"] and rastrel_conectado and not r:
            _diverg(div, "rastrel", "TSI concluído, mas nenhum bag deste lote no RASTREL.",
                    nivel="PENDENCIA", codigo="tsi_sem_rastrel")
        if q and r and not q.get("bags"):
            _diverg(div, "bags", "A Qualidade não informa quantos bags são previstos.",
                    nivel="PENDENCIA", codigo="sem_bags_previstos")

        situacao, motivo = _situacao(q, t, r, tsi_conectado, rastrel_conectado)
        etapas = _etapas(q, t, r, tsi_conectado, rastrel_conectado)
        if sc and not r and rastrel_conectado:
            # lote só em sacas: não há bag/tag a conferir; a expedição vem das saídas das sacas
            etapas["rastrel"] = _etapa("INDETERMINADO", f"Lote em sacas no RASTREL ({sc['pilhas']} pilha(s), "
                                       f"{sc['paletes']} palete(s) NFC); bags previstos não se aplicam.")
            etapas["expedicao"] = _etapa_expedicao_sacaria(sc)

        if not tsi_conectado:
            tsi_status = "NÃO CONECTADO"
        elif not t:
            tsi_status = "SEM ORDEM COM LOTE"
        elif t["abertas"]:
            tsi_status = "EM ANDAMENTO"
        else:
            tsi_status = "CONCLUÍDO"

        if not rastrel_conectado:
            rastrel_status = "NÃO CONECTADO"
        elif not r:
            rastrel_status = "SEM BAGS"
        elif q and q.get("bags") and r["tags"] >= q["bags"]:
            rastrel_status = "COMPLETO"
        elif q and q.get("bags"):
            rastrel_status = "PARCIAL"
        else:
            rastrel_status = "COM BAGS"

        base = q or {}
        doc = {
            "esquema": ESQUEMA,
            "lotId": lot_id,
            "lotCode": code,
            "crop": crop,
            "safra": crop,
            "safraPresumida": not q and not any(x and x.get("safraInformada") for x in (t, r)),
            # sem Qualidade e sem safra gravada no TSI/RASTREL: SOJA2526 presumida (registro antigo)
            "cultura": cultura or None,
            # de onde o lote é conhecido (cada bloco abaixo só existe se a fonte tiver o lote)
            "origens": {"qualidade": bool(q), "tsi": bool(t), "rastrel": bool(r)},
            "cultivar": base.get("cultivar") or (sorted(t["cultivares"])[0] if t and t["cultivares"] else None)
                        or (_unico(r["cultivares"]) if r and not isinstance(_unico(r["cultivares"]), list) else None),
            "categoria": base.get("categoria") or (_unico(r["categorias"]) if r and not isinstance(_unico(r["categorias"]), list) else None),
            "peneira": base.get("peneira") or (_unico(r["peneiras"]) if r and not isinstance(_unico(r["peneiras"]), list) else None),
            "pms": base.get("pms"),
            # Qualidade (fonte oficial: cultivar, categoria, peneira, resultados, aprovação, classe)
            "qualidadeStatus": q["status"] if q else "NÃO ENCONTRADO",
            "qualidadeClasse": q["classe"] if q else None,
            "qualidade": None if not q else {
                "fonte": q["fonte"], "rotulo": q["rotulo"], "bags": q["bags"], "kg": q["kg"],
                "germ": q["germ"], "vigor": q["vigor"], "pms": q["pms"],
                "germFonte": q.get("germFonte"), "vigorFonte": q.get("vigorFonte"),
            },
            # TSI (fonte oficial: ordens, receita, origem/destino)
            "tsiStatus": tsi_status,
            "sourceLotId": lot_id if t else None,
            "treatedLotId": (montar_id_lote(crop, cultura, treated) if treated else None),
            "tsi": None if not t else {
                "ordens": sorted(t["ordens"], key=lambda o: (o.get("data") or "", o["ordem"])),
                "bagsOrigem": round(t["qtdOrigem"], 2), "embalagensDestino": round(t["qtdDestino"], 2),
                "kg": round(t["kg"], 1), "pms": sorted(t["pms"]),
            },
            "parentLotIds": [],
            # RASTREL (fonte oficial: bag, tag, localização, movimentação, carga, expedição)
            "rastrelStatus": rastrel_status,
            "totalBags": int(base["bags"]) if base.get("bags") else None,
            "taggedBags": r["tags"] if r else 0,
            "rastrel": None if not r else {
                "bags": r["bags"], "tags": r["tags"], "kg": round(r["kg"], 1),
                "expedidos": r["expedidos"], "industria": r.get("industria", 0), "emEstoque": r["emEstoque"],
                "tratamentos": r["tratamentos"], "cultivares": r["cultivares"],
            },
            "modulos": [m for m, v in (("QUALIDADE", q), ("TSI", t), ("RASTREL", r or sc)) if v],
            "situacao": situacao,
            "motivo": motivo,
            "divergencias": div,          # todos os alertas, com "nivel" (DIVERGENCIA/AVISO/PENDENCIA)
            "alertasPorNivel": {n: sum(1 for d in div if d["nivel"] == n) for n in NIVEIS},
            "etapas": etapas,
            "presente": True,
        }
        if sc:
            # Sacaria do RASTREL (sacas SC em pilhas e paletes NFC): só nos lotes que têm sacas
            doc["sacaria"] = _bloco_sacaria(sc)
            doc["origens"]["sacaria"] = True
            if not doc["cultivar"]:
                cv = _unico(sc["cultivares"])
                doc["cultivar"] = cv if cv and not isinstance(cv, list) else None
        if q and q.get("beneficiamento"):
            # Beneficiamento do Inverno vinculado ao MESMO lote (não é identidade nova)
            doc["beneficiamento"] = q["beneficiamento"]
        if doc["cultivar"] and not base.get("cultivar"):
            # cultivar veio do TSI/RASTREL ('Zeus', '56IX58RSF I2X (TITANIUM)'): usa o código da Qualidade,
            # para o filtro e o resumo por cultivar juntarem o mesmo material
            doc["cultivar"] = (codigos_cv or {}).get(cultivar_canonica(doc["cultivar"], apelidos), doc["cultivar"])
        doc["cultivarNome"] = (nomes or {}).get(cultivar_canonica(doc["cultivar"], apelidos)) if doc["cultivar"] else None
        doc["hash"] = hashlib.sha256(json.dumps(doc, sort_keys=True, ensure_ascii=False, default=list)
                                     .encode()).hexdigest()[:16]
        doc["lastUpdate"] = carimbo
        docs[lot_id] = doc
    return docs


# ---------------------------------------------------------------- leitura (somente leitura)

def _cliente_leitura(projeto, var_credencial):
    """Cliente Firestore com a credencial federada (WIF) do projeto.
    O arquivo vem do google-github-actions/auth; não há chave JSON."""
    import google.auth
    from google.cloud import firestore
    caminho = os.environ.get(var_credencial, "").strip()
    if not caminho or not os.path.exists(caminho):
        raise SystemExit(f"ERRO: credencial {var_credencial} não encontrada (WIF não configurado?).")
    cred, _ = google.auth.load_credentials_from_file(
        caminho, scopes=["https://www.googleapis.com/auth/datastore"])
    return firestore.Client(project=projeto, credentials=cred)


def _ler_colecao(cliente, nome, campos=None):
    q = cliente.collection(nome)
    if campos:
        q = q.select(campos)  # só os campos necessários
    docs = []
    for d in q.stream():
        x = d.to_dict() or {}
        x["id"] = d.id
        docs.append(x)
    return docs


def ler_tsi():
    c = _cliente_leitura(PROJETO_TSI, "TSI_CREDENCIAIS")
    return _ler_colecao(c, "lotesTratamento",
                        ["numeroLote", "status", "data", "cultivar", "receitaNome", "lotesDetalhe",
                         "safra", "cultura"])


def ler_rastrel():
    c = _cliente_leitura(PROJETO_RASTREL, "RASTREL_CREDENCIAIS")
    return _ler_colecao(c, "bags",
                        ["lote", "epc", "cultivar_nome", "categoria", "peneira", "peso_kg", "tratamento", "status",
                         "safra", "cultura", "localizacao_atual"])


def ler_sacaria():
    """Pilhas/paletes de sacas e o histórico de sacas do RASTREL (só leitura, mesma credencial)."""
    c = _cliente_leitura(PROJETO_RASTREL, "RASTREL_CREDENCIAIS")
    sac = _ler_colecao(c, "sacaria", ["lote", "cultivar", "tratamento", "especie", "tipo", "saldo_sc", "inicial_sc", "status"])
    movs = _ler_colecao(c, "sacaria_movs", ["tipo", "sacaria_id", "qtd_sc", "destino", "numero_oc", "estorna_mov"])
    return sac, movs


def ler_mapa_fisico():
    """Documento mapa/fisico do RASTREL (mapa do Excel + lotes cadastrados no mapa).
    Só leitura, mesma credencial federada. Ausente → None."""
    c = _cliente_leitura(PROJETO_RASTREL, "RASTREL_CREDENCIAIS")
    d = c.collection("mapa").document("fisico").get()
    return d.to_dict() if d.exists else None


def publicar_localizacao_inverno(dados, bags, simular=False, carimbo=None):
    """Monta e publica qualidade/LOCAL_RASTREL_INVERNO (localização atual no RASTREL
    dos lotes do Beneficiamento de Inverno). Só grava quando o conteúdo muda
    (o carimbo não entra na comparação). Nada é gravado no RASTREL."""
    import localizacao_rastrel as lr
    import seedmax_dados as store
    try:
        fisico, erro_mapa = ler_mapa_fisico(), None
    except Exception as e:  # noqa: BLE001 — sem o mapa, segue só com os bags
        fisico, erro_mapa = None, f"{type(e).__name__}: {e}"
    lotes = lr.resumir(bags, fisico, dados.get("BENEF_INVERNO"),
                       lr.codigos_de_outras_safras(dados, bags))
    fontes = {"bags": True, "mapaFisico": fisico is not None}
    n_pos = sum(1 for x in lotes.values() if x.get("posicoes"))
    print(f"Localização RASTREL (Inverno): {n_pos} lotes do Beneficiamento com posição atual · "
          f"{sum(1 for x in lotes.values() if x.get('avisos'))} com aviso · mapa/fisico "
          + ("lido" if fisico is not None else f"NÃO lido ({erro_mapa or 'documento não existe'})"))
    atual = dados.get(lr.CONJUNTO) or {}
    if isinstance(atual, dict) and atual.get("lotes") == lotes and atual.get("fontes") == fontes:
        print(f"{lr.CONJUNTO}: sem mudança")
        return False
    if simular:
        print(f"{lr.CONJUNTO}: mudou (SIMULAÇÃO — nada gravado)")
        return False
    novo = {"atualizadoEm": carimbo, "fontes": fontes, "lotes": lotes}
    store.publicar(store.conectar(), {lr.CONJUNTO: novo}, carimbo, renovar_verificacao=False)
    print(f"{lr.CONJUNTO}: publicado ({len(lotes)} lotes)")
    return True


def provar_somente_leitura():
    """Tenta UMA escrita impossível em cada módulo: atualizar um documento que
    não existe, numa coleção que não existe, com pré-condição de data de 2000.
    Mesmo que a permissão existisse, nada seria gravado. Esperado: 403."""
    from google.api_core import exceptions as gex
    ok = True
    for nome, projeto, var in (("TSI", PROJETO_TSI, "TSI_CREDENCIAIS"),
                               ("RASTREL", PROJETO_RASTREL, "RASTREL_CREDENCIAIS")):
        if os.environ.get(f"CENTRAL_{nome}", "").lower() != "sim":
            print(f"{nome}: não conectado (pulado)")
            continue
        c = _cliente_leitura(projeto, var)
        ref = c.collection("__central_lotes_prova_somente_leitura").document("nao-existe")
        try:
            ref.update({"x": 1}, option=c.write_option(
                last_update_time=datetime(2000, 1, 1, tzinfo=timezone.utc)))
            print(f"{nome}: ATENÇÃO — escrita não foi recusada por permissão")
            ok = False
        except gex.PermissionDenied:
            print(f"{nome}: escrita RECUSADA (somente leitura confirmado)")
        except (gex.NotFound, gex.FailedPrecondition) as e:
            print(f"{nome}: ATENÇÃO — a credencial tem permissão de escrita ({type(e).__name__}); nada foi gravado")
            ok = False
        # leitura deve funcionar
        list(c.collection("bags" if nome == "RASTREL" else "lotesTratamento").limit(1).stream())
        print(f"{nome}: leitura OK")
    if not ok:
        raise SystemExit(1)


# ---------------------------------------------------------------- gravação (só lots/ no seedmax)

def identidade_documento(lot_id, a):
    """Identidade SAFRA+CULTURA+LOTE de um documento já gravado em lots/.
    SEMSAFRA_X (documento antigo) e doc sem cultura → Verão/Soja, como antes."""
    safra = str(a.get("crop") or a.get("safra") or (lot_id.split("_", 1)[0] if "_" in lot_id else "")).upper()
    if safra in ("", SEM_SAFRA):
        safra = SAFRA_VERAO
    code = a.get("lotCode")
    if not code:
        if not safra.startswith("SOJA"):
            return lot_id            # sem lotCode não dá para separar cultura/lote com segurança
        code = lot_id.split("_", 1)[1] if "_" in lot_id else lot_id
    if not safra.startswith("SOJA"):
        # documento gravado com o lote "226001.0" (robô antigo) → é o lote "226001"
        code = codigo_lote_inverno(codigo_lote(code))
    return montar_id_lote(safra, a.get("cultura"), code)


def planejar_gravacao(docs, atuais, carimbo=None):
    """Plano de gravação, sem rede. atuais = {lotId: {hash, presente, lotCode, crop, cultura}}.
    Devolve {"gravar": {id: doc}, "marcar": {id: patch}, "iguais": n, "substituidos": n,
             "ausentes": n, "perdidos": [ids]}.
    Nunca apaga. Documento antigo cuja IDENTIDADE (safra+cultura+lote) ganhou
    outro lotId (SEMSAFRA_X → SOJA2526_X) fica presente=false com
    substituidoPor; documento que sumiu de todas as fontes fica presente=false
    (como antes) e é listado em 'perdidos'. Um lote de outra safra/cultura com
    o mesmo número NUNCA substitui nem marca outro."""
    plano = {"gravar": {}, "marcar": {}, "iguais": 0, "substituidos": 0, "ausentes": 0, "perdidos": []}
    for lot_id, doc in docs.items():
        a = atuais.get(lot_id) or {}
        if a.get("hash") == doc["hash"] and a.get("presente", True):
            plano["iguais"] += 1
        else:
            plano["gravar"][lot_id] = doc
    for lot_id, a in atuais.items():
        if lot_id in docs or a.get("presente", True) is False:
            continue
        ident = identidade_documento(lot_id, a)
        novo = ident if (ident in docs and ident != lot_id) else None
        if novo:
            plano["marcar"][lot_id] = {"presente": False, "substituidoPor": novo, "mescladoEm": carimbo}
            plano["substituidos"] += 1
        else:
            plano["marcar"][lot_id] = {"presente": False}
            plano["ausentes"] += 1
            plano["perdidos"].append(lot_id)
    return plano


def gravar_lots(docs, simular=False, carimbo=None, destino=None):
    import seedmax_dados as store
    destino = destino or store.conectar()
    col = destino.db.collection("lots")
    atuais = {d.id: (d.to_dict() or {}) for d in col.select(["hash", "presente", "lotCode", "crop", "cultura"]).stream()}
    plano = planejar_gravacao(docs, atuais, carimbo)
    batch, n = destino.db.batch(), 0

    def enviar():
        nonlocal batch, n
        if n and not simular:
            batch.commit()
        batch, n = destino.db.batch(), 0

    for lot_id, doc in plano["gravar"].items():
        batch.set(col.document(lot_id), doc)
        n += 1
        if n >= 400:
            enviar()
    for lot_id, patch in plano["marcar"].items():
        batch.set(col.document(lot_id), patch, merge=True)  # nunca apaga
        n += 1
        if n >= 400:
            enviar()
    enviar()
    plano["atuaisPresentes"] = sum(1 for a in atuais.values() if a.get("presente", True))
    return plano


def estatisticas_uniao(qualidade, tsi, rastrel):
    """Contagem por origem, união e duplicidades evitadas."""
    Q, T, R = set(qualidade), set(tsi or {}), set(rastrel or {})
    uniao = Q | T | R
    grafias = 0
    for fonte in (qualidade, tsi or {}, rastrel or {}):
        for x in fonte.values():
            variantes = x.get("codigosOriginais") or set()
            grafias += max(0, len(variantes) - 1)
    return {
        "qualidade": len(Q), "tsi": len(T), "rastrel": len(R), "uniao": len(uniao),
        "soQualidade": len(Q - T - R), "soTsi": len(T - Q - R), "soRastrel": len(R - Q - T),
        "qualidadeTsi": len((Q & T) - R), "qualidadeRastrel": len((Q & R) - T), "tsiRastrel": len((T & R) - Q),
        "tresFontes": len(Q & T & R),
        "mesclasEntreFontes": len(Q) + len(T) + len(R) - len(uniao),
        "grafiasUnificadas": grafias,
    }


def sincronizar(simular=False):
    import seedmax_dados as store
    carimbo = datetime.now(timezone(timedelta(hours=-3))).strftime("%d/%m/%Y %H:%M")
    cliente = store.conectar()
    _, dados = store.ler_conjuntos(cliente)
    n_ident = anexar_identificacoes_dosn(dados, ler_identificacoes_dosn(cliente))
    print(f"Identificações da DOSN (Inverno) aplicadas ao cálculo: {n_ident}")
    cv_meta = dict(dados.get("CV_META_INVERNO") or {}, **(dados.get("CV_META") or {}))
    apelidos = montar_apelidos(cv_meta)
    q = resumir_qualidade(dados)
    vinc, sem_lote = vincular_beneficiamento_inverno(q, dados.get("BENEF_INVERNO"))
    print(f"Beneficiamento Inverno: {len(vinc)} lotes vinculados a lotes existentes"
          + (f" · {len(sem_lote)} ainda sem lote na Qualidade (não entram na Central): "
             + ", ".join(sem_lote[:30]) if sem_lote else ""))
    por_safra = {}
    for x in q.values():
        k = x["safra"] + ("/" + x["cultura"] if not x["safra"].startswith("SOJA") else "")
        por_safra[k] = por_safra.get(k, 0) + 1
    print(f"Qualidade: {len(q)} lotes · {json.dumps(por_safra, ensure_ascii=False, sort_keys=True)}")

    tsi_on = os.environ.get("CENTRAL_TSI", "").lower() == "sim"
    rastrel_on = os.environ.get("CENTRAL_RASTREL", "").lower() == "sim"
    t, est = ({}, {})
    if tsi_on:
        t, est = resumir_tsi(ler_tsi())
        print(f"TSI: {est['ordens']} ordens, {est['ordensComLote']} com lote → {len(t)} lotes"
              f" · {est['linhasComLotId']} linhas com sourceLotId · {est['lotePendente']} abertas com LOTE PENDENTE")
        print(f"TSI: ordens com lote por safra/cultura: {json.dumps(est['culturas'], ensure_ascii=False, sort_keys=True)}")
        outras = {k: v for k, v in est["safras"].items() if k not in SAFRAS}
        if outras:
            print(f"TSI: ATENÇÃO — ordens gravadas com safra desconhecida (lidas como {SAFRA_VERAO}): {outras}")
    else:
        print("TSI: não conectado")
    r, bags_rastrel = {}, None
    if rastrel_on:
        bags_rastrel = ler_rastrel()
        r = resumir_rastrel(bags_rastrel)
        print(f"RASTREL: {sum(x['bags'] for x in r.values())} bags → {len(r)} lotes")
    else:
        print("RASTREL: não conectado")
    sc = {}
    if rastrel_on:
        try:
            sac, movs = ler_sacaria()
            sc = resumir_sacaria(sac, movs, indice_codigos(q, t, r))
            print(f"RASTREL sacaria: {len(sac)} pilhas/paletes, {len(movs)} registros → {len(sc)} lotes"
                  f" · {sum(1 for x in sc.values() if x['lotIdPresumido'])} sem lote correspondente (lotId pela espécie)")
        except Exception as e:  # noqa: BLE001 — sem a sacaria, a Central segue só com os bags
            sc = {}
            print(f"RASTREL sacaria: NÃO lida ({type(e).__name__}: {e}) — Central segue sem sacaria")

    docs = consolidar(q, t, r, apelidos, carimbo, tsi_conectado=tsi_on, rastrel_conectado=rastrel_on,
                      nomes=montar_nomes(cv_meta), codigos_cv=montar_codigos(cv_meta), sacaria=sc)
    cont = {}
    for d in docs.values():
        cont[d["situacao"]] = cont.get(d["situacao"], 0) + 1
    print("Situação:", json.dumps(cont, ensure_ascii=False))
    print("Com correspondência entre módulos:", sum(1 for d in docs.values() if len(d["modulos"]) > 1))
    # um contador por nível (o mesmo lote pode aparecer em mais de um nível)
    rotulos = {"DIVERGENCIA": "Lotes com divergência", "AVISO": "Lotes com aviso",
               "PENDENCIA": "Lotes com pendência informacional"}
    for n in NIVEIS:
        lotes_n = sum(1 for d in docs.values() if d["alertasPorNivel"][n])
        total_n = sum(d["alertasPorNivel"][n] for d in docs.values())
        print(f"{rotulos[n]}: {lotes_n} ({total_n} alertas)")
    print("Lotes sem nenhum alerta:", sum(1 for d in docs.values() if not d["divergencias"]))
    print("Cultivares:", len({d["cultivar"] for d in docs.values() if d["cultivar"]}))
    e = estatisticas_uniao(q, t, r)
    print("Cadastro Mestre:", json.dumps(e, ensure_ascii=False))
    faltando = [k for k in q if k not in docs]
    if faltando:
        raise SystemExit(f"ERRO: lotes da Qualidade fora do consolidado: {faltando[:20]}")
    p = gravar_lots(docs, simular=simular, carimbo=carimbo)
    print(f"lots/: {len(p['gravar'])} gravados, {p['iguais']} sem mudança, "
          f"{p['substituidos']} antigos substituídos (presente=false, substituidoPor), "
          f"{p['ausentes']} sumiram das fontes (presente=false)"
          + (" (SIMULAÇÃO — nada gravado)" if simular else ""))
    if p["perdidos"]:
        print("Sumiram de todas as fontes:", ", ".join(sorted(p["perdidos"])[:50]))
    # Localização atual (RASTREL) do Beneficiamento de Inverno. Falha aqui não
    # desfaz nem bloqueia a Central: a tela continua com a localização da planilha.
    if bags_rastrel is not None:
        try:
            publicar_localizacao_inverno(dados, bags_rastrel, simular=simular, carimbo=carimbo)
        except Exception as e:  # noqa: BLE001
            print(f"::warning::Localização RASTREL (Inverno) não publicada: {type(e).__name__}: {e}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "sincronizar":
        try:
            sincronizar(simular="--simular" in sys.argv)
        except Exception as e:  # noqa: BLE001
            if type(e).__name__ != "ResourceExhausted":
                raise
            # 429: cota diária de leituras do Firestore esgotada (num dos projetos). As leituras de
            # TSI e RASTREL vêm antes de qualquer gravação em lots/.
            print(f"::error::Cota de leituras do Firestore esgotada ({e}). A Central NÃO foi atualizada nesta "
                  "execução; a cota volta no dia seguinte. Se repetir, aumente CENTRAL_INTERVALO_MIN.")
            sys.exit(1)
    elif cmd == "provar-somente-leitura":
        provar_somente_leitura()
    else:
        print(__doc__)
        sys.exit(2)
