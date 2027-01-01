'use strict';
// SEEDMAX — núcleo da consulta de lote de soja para vendedores.
// Sem dependência de Firebase: recebe as leituras por injeção, igual à ponte
// de login. A Cloud Function (index.js) só liga as peças.
//
// Regras:
//  - busca só pelo número COMPLETO do lote (normaliza caixa/espaço/hífen,
//    nunca completa número parcial, nunca lista, nunca sugere);
//  - responde só os campos liberados, mesmo que o documento tenha algo a
//    mais gravado por engano (lista branca na saída);
//  - lote fora do recorte (reprovado, pendente, comprado sem status
//    reconhecido, duplicado) nem existe na coleção reduzida: a resposta é
//    a mesma de lote inexistente;
//  - limite de tentativas por IP é conferido ANTES da busca.

const CAMPOS_LIBERADOS = [
  'lote', 'cultivar', 'categoria', 'germinacaoOficial', 'vigorOficial',
  'pmsEtiqueta', 'peneiraLetra', 'peneiraMm', 'status', 'motivo'
];

function normalizarLote(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

class ErroConsulta extends Error {
  constructor(http, codigo) {
    super(codigo);
    this.http = http;
    this.codigo = codigo;
  }
}

/**
 * deps: {
 *   conferirLimite(ip) -> Promise<boolean>  // false = estourou o limite
 *   buscarLote(chave)  -> Promise<doc|null> // doc da coleção reduzida
 *   registrar(evento)                       // sem número de lote nem IP cru
 * }
 */
function criarConsulta(deps) {
  return async function consultar({ lote, ip }) {
    const inicio = Date.now();
    const fim = (resultado) => deps.registrar({ resultado, ms: Date.now() - inicio });

    const chave = normalizarLote(lote);
    if (!chave || chave.length > 40) {
      fim('lote-invalido');
      throw new ErroConsulta(400, 'lote-invalido');
    }
    if (!(await deps.conferirLimite(ip))) {
      fim('limite');
      throw new ErroConsulta(429, 'muitas-tentativas');
    }
    const doc = await deps.buscarLote(chave);
    if (!doc) {
      fim('nao-encontrado');
      throw new ErroConsulta(404, 'lote-nao-encontrado');
    }
    const saida = {};
    for (const campo of CAMPOS_LIBERADOS) {
      saida[campo] = doc[campo] === undefined ? null : doc[campo];
    }
    fim('ok');
    return saida;
  };
}

module.exports = { criarConsulta, normalizarLote, ErroConsulta, CAMPOS_LIBERADOS };
