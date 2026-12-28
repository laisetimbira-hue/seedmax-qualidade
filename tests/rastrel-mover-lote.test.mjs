// RASTREL › Mover lote inteiro de um armazém/bloco para outro (sem navegador).
// Rodar: node --test tests/rastrel-mover-lote.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
function mapaHtml() {
  const ini = html.indexOf('<iframe title="Mapa de Bags" srcdoc="');
  assert.ok(ini >= 0, 'iframe do mapa');
  const de = html.indexOf('srcdoc="', ini) + 'srcdoc="'.length;
  const ate = html.indexOf('"', de);
  return html.slice(de, ate)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
const mapa = mapaHtml();
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1])
  .find(s => s.includes('function blockCard('));
function trecho(ini, fim) {
  const a = app.indexOf(ini), b = app.indexOf(fim, a);
  assert.ok(a >= 0 && b > a, 'trecho ' + ini);
  return app.slice(a, b);
}
function helpers() {
  const ctx = { STATE: { fisico: null, bags: [], sacaria: [] }, ORDEM: ['Armazém 3', 'Armazém 4'] };
  vm.createContext(ctx);
  const codigo =
    trecho('function normLote(', 'function indiceRastrel(') +
    trecho('function numFromQtd(', 'function allBags(') +
    trecho('function blockLabel(', 'function ladoRange(') +
    trecho('/* RASTREL_FILAS_V1 —', '/* /RASTREL_FILAS_V1 */') +
    trecho('function unidadePilha(', 'function retratoPilha(') +
    trecho('function pilhasDoLote(', '/* Saída:') +
    trecho('/* RASTREL_MOVER_LOTE_V1', 'function resumoMovimentoLote(') +
    '\nthis.f={aplicarMovimentoLote,bagsDoLoteParaMover,blocoDestinoLote,pilhasDoLote};';
  vm.runInContext(codigo, ctx);
  return ctx.f;
}
const pilha = (lote, qtd, extra = {}) => ({ lote, lotes: [lote], cultivar: 'ESMERALDA', qtd, file: 0, ...extra });
const fisico = () => ({ armazens: {
  'Armazém 3': [{ id: 'A3B11', pilhas: [pilha('27AB50', '20BB'), pilha('27AB51', '10BB')] },
                { id: 'A3B12', pilhas: [] }],
  'Armazém 4': [{ id: 'A4B14', pilhas: [pilha('27AB50', '5BB')] },
                { id: 'A4B15', pilhas: [] }],
}});

test('script do mapa continua com sintaxe válida e botão Mover lote nas pilhas', () => {
  assert.doesNotThrow(() => new vm.Script(app));
  assert.ok((mapa.match(/'Mover lote'/g) || []).length >= 3);
});

test('move todas as pilhas manuais do lote para outro armazém, sem duplicar', () => {
  const f = helpers(); const atual = fisico();
  const r = f.aplicarMovimentoLote(atual, '27AB50', 'Armazém 4', 'A4B15');
  assert.equal(r.pilhasMovidas, 2); assert.equal(r.qtd, 25);
  const destino = atual.armazens['Armazém 4'].find(b => b.id === 'A4B15');
  assert.equal(destino.pilhas.length, 1);
  assert.equal(destino.pilhas[0].qtd, '25BB');
  assert.equal(f.pilhasDoLote(atual, '27AB50').length, 1);
  // outro lote intacto
  assert.equal(atual.armazens['Armazém 3'][0].pilhas[0].lote, '27AB51');
});

test('destino onde o lote já está: soma na pilha existente', () => {
  const f = helpers(); const atual = fisico();
  const r = f.aplicarMovimentoLote(atual, '27AB50', 'Armazém 4', 'A4B14');
  assert.equal(r.pilhasMovidas, 1);
  const destino = atual.armazens['Armazém 4'].find(b => b.id === 'A4B14');
  assert.equal(destino.pilhas.length, 1);
  assert.equal(destino.pilhas[0].qtd, '25BB');
});

test('destino inválido não altera nada', () => {
  const f = helpers(); const atual = fisico(); const antes = JSON.stringify(atual);
  assert.throws(() => f.aplicarMovimentoLote(atual, '27AB50', 'Armazém 9', 'A9B1'), /destino inválido/);
  assert.throws(() => f.aplicarMovimentoLote(atual, '27AB50', 'Armazém 4', 'A4B99'), /destino inválido/);
  assert.equal(JSON.stringify(atual), antes);
});

test('bags do lote: só em estoque/aguardando tag fora do destino; expedido fica', () => {
  const f = helpers();
  const bags = [
    { id: '1', lote: '27AB50', status: 'em_estoque', epc: 'E1', localizacao_atual: 'A3B11' },
    { id: '2', lote: '27ab50', status: 'aguardando_tag', epc: null, localizacao_atual: 'A3B11' },
    { id: '3', lote: '27AB50', status: 'expedido', epc: 'E3', localizacao_atual: 'A3B11' },
    { id: '4', lote: '27AB50', status: 'em_estoque', epc: 'E4', localizacao_atual: 'A4B15' },
    { id: '5', lote: '27AB51', status: 'em_estoque', epc: 'E5', localizacao_atual: 'A3B11' },
  ];
  assert.deepEqual(f.bagsDoLoteParaMover(bags, '27AB50', 'A4B15').map(b => b.id), ['1', '2']);
});

test('fila de destino: o lote entra na fila escolhida, no mesmo bloco ou em outro', () => {
  const f = helpers(); const atual = fisico();
  let r = f.aplicarMovimentoLote(atual, '27AB51', 'Armazém 3', 'A3B11', 2);   // só troca de fila
  assert.equal(r.pilhasMovidas, 1); assert.deepEqual([...r.filasOrigem], [1]);
  const b11 = atual.armazens['Armazém 3'][0];
  assert.deepEqual(b11.pilhas.map(p => [p.lote, p.file, p.qtd]), [['27AB50', 0, '20BB'], ['27AB51', 2, '10BB']]);
  r = f.aplicarMovimentoLote(atual, '27AB51', 'Armazém 3', 'A3B11', 2);       // já está lá
  assert.equal(r.pilhasMovidas, 0);
  f.aplicarMovimentoLote(atual, '27AB50', 'Armazém 4', 'A4B15', 1);
  assert.deepEqual(atual.armazens['Armazém 4'][1].pilhas.map(p => [p.lote, p.file, p.qtd]), [['27AB50', 1, '25BB']]);
});

test('bags do lote com fila de destino: mudam os de outra fila do mesmo bloco', () => {
  const f = helpers();
  const bags = [
    { id: '1', lote: 'L', status: 'em_estoque', localizacao_atual: 'A3B11' },
    { id: '2', lote: 'L', status: 'em_estoque', localizacao_atual: 'A3B11', fila_mapa: { bloco: 'A3B11', fila: 3 } },
  ];
  assert.deepEqual(f.bagsDoLoteParaMover(bags, 'L', 'A3B11', 2, 3).map(b => b.id), ['1']);
  assert.deepEqual(f.bagsDoLoteParaMover(bags, 'L', 'A3B11', 0, 3).map(b => b.id), ['2']);
});
