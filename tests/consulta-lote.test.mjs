// Consulta de lote de soja para vendedores: função intermediária + calculadora.
// Rodar: node --test tests/consulta-lote.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { criarConsulta, normalizarLote, ErroConsulta } = require('../consulta-funcao/consulta.js');

const DOC = {
  lote: '26S1047', cultivar: 'ZEUS', categoria: 'S1',
  germinacaoOficial: 94, vigorOficial: 90, pmsEtiqueta: 186.4,
  peneiraLetra: 'E', peneiraMm: 6.5, status: 'Aprovado',
  motivo: 'Aprovado · germinação oficial 94% · vigor oficial 90%',
  // campos que nunca podem sair, mesmo se gravados por engano:
  ubs: 'SCV', empresa: 'X', lote_origem: 'Y', kg: 10000, bags: 10
};

function consulta({ limite = true } = {}) {
  const eventos = [];
  const fn = criarConsulta({
    conferirLimite: async () => limite,
    buscarLote: async (chave) => (chave === '26S1047' ? DOC : null),
    registrar: (e) => eventos.push(e)
  });
  return { fn, eventos };
}

test('busca exata: caixa, espaço e hífen normalizam; parcial não encontra', async () => {
  const { fn } = consulta();
  assert.equal((await fn({ lote: ' 26s-1047 ', ip: '1.2.3.4' })).lote, '26S1047');
  await assert.rejects(fn({ lote: '26S104', ip: '1.2.3.4' }),
    (e) => e instanceof ErroConsulta && e.http === 404);
  await assert.rejects(fn({ lote: '26S10470', ip: '1.2.3.4' }),
    (e) => e.http === 404);
  assert.equal(normalizarLote('26S104'), '26S104');
});

test('saída só com campos liberados, mesmo com documento contaminado', async () => {
  const { fn, eventos } = consulta();
  const saida = await fn({ lote: '26S1047', ip: '1.2.3.4' });
  assert.deepEqual(Object.keys(saida), [
    'lote', 'cultivar', 'categoria', 'germinacaoOficial', 'vigorOficial',
    'pmsEtiqueta', 'peneiraLetra', 'peneiraMm', 'status', 'motivo'
  ]);
  assert.equal(saida.ubs, undefined);
  assert.equal(saida.empresa, undefined);
  // log sem número de lote nem IP
  assert.deepEqual(Object.keys(eventos[0]).sort(), ['ms', 'resultado']);
});

test('limite de tentativas barra antes da busca', async () => {
  const { fn } = consulta({ limite: false });
  await assert.rejects(fn({ lote: '26S1047', ip: '1.2.3.4' }),
    (e) => e.http === 429 && e.codigo === 'muitas-tentativas');
});

test('lote vazio ou absurdo é recusado', async () => {
  const { fn } = consulta();
  await assert.rejects(fn({ lote: '', ip: 'x' }), (e) => e.http === 400);
  await assert.rejects(fn({ lote: null, ip: 'x' }), (e) => e.http === 400);
  await assert.rejects(fn({ lote: 'A'.repeat(41), ip: 'x' }), (e) => e.http === 400);
});

// ---- calculadora da página (mesmo código que vai para o celular) ----
const pagina = readFileSync(new URL('../consulta/index.html', import.meta.url), 'utf8');
const trecho = pagina.slice(
  pagina.indexOf('/* CONSULTA_LOTE_CALC_V1'),
  pagina.indexOf('/* /CONSULTA_LOTE_CALC_V1 */')
);
const calcularPlantio = new Function(trecho + '; return calcularPlantio;')();

test('calculadora: exemplo conferido à mão, só pela germinação oficial', () => {
  const r = calcularPlantio({
    bb: 10, pesoBagKg: 1000, areaHa: 160, espacamentoCm: 45,
    populacaoMilHa: 300, pms: 186.4, germinacao: 94
  });
  assert.equal(r.kgHa, 62.5);
  assert.ok(Math.abs(r.sementesM - 15.09) < 0.01);
  assert.ok(Math.abs(r.plantasM - 14.18) < 0.01);
  assert.ok(Math.abs(r.plantasHa / 1000 - 315.2) < 0.1);
  assert.ok(Math.abs(r.coberturaHa - 168.1) < 0.1);
  assert.ok(Math.abs(r.bbNecessarios - 9.52) < 0.01);
  assert.ok(r.diferencaBb > 0);
});

test('calculadora: valor inválido não inventa resultado', () => {
  const base = { bb: 10, pesoBagKg: 1000, areaHa: 160, espacamentoCm: 45, populacaoMilHa: 300, pms: 186.4, germinacao: 94 };
  assert.equal(calcularPlantio({ ...base, pms: null }), null);
  assert.equal(calcularPlantio({ ...base, germinacao: 0 }), null);
  assert.equal(calcularPlantio({ ...base, areaHa: 0 }), null);
  // sem população desejada: dose e sementes/m continuam, cobertura sai
  const r = calcularPlantio({ ...base, populacaoMilHa: NaN });
  assert.equal(r.coberturaHa, null);
  assert.equal(r.kgHa, 62.5);
});

test('página: sem lote embutido, sem sugestões, sem campos internos', () => {
  assert.ok(!pagina.includes('26S1047') || pagina.includes('placeholder="Ex.: 26S1047"'));
  assert.ok(!/datalist|autocomplete="on"|sugest/i.test(pagina));
  for (const proibido of ['lote_origem', 'hipoclorito', 'tz_viab', 'umidade']) {
    assert.ok(!pagina.includes(proibido), proibido);
  }
  assert.match(pagina, /SEED/);
  assert.match(pagina, /sem desconto de emergência/);
});

test('regras: coleção reduzida e contadores fechados para o navegador', () => {
  const regras = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  // nenhuma liberação para as coleções da consulta: vale o fechamento geral
  assert.ok(!/consulta_lotes_soja|consulta_limites/.test(regras));
  assert.match(regras, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  // qualidade/ continua exigindo perfil: nenhuma regra afrouxada
  assert.match(regras, /match \/qualidade\/\{doc\} \{\s*allow read: if temPerfil/);
});
