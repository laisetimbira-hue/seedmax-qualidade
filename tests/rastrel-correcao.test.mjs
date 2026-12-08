// RASTREL › Mapa físico: telas de correção, estorno e refazer (sem navegador).
// Rodar: node --test tests/rastrel-correcao.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 8, fim = html.indexOf('"', ini);
const mapa = html.slice(ini, fim).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const trecho = (a, b) => { const i = app.indexOf(a), j = app.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return app.slice(i, j); };
const F = (() => { const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('function normLote(', 'function clonar(') + trecho('function numFromQtd(', 'function allBags(') +
    trecho('/* RASTREL_CORRECAO_V1', '/* /RASTREL_CORRECAO_V1 */') + trecho('function totaisMovs(', '/* /RASTREL_MOV_V2 */') +
    '\nthis.f={tipoMov,motivoNaoEstorna,motivoNaoCancela,estornosPorId,validarCorrecao,definirQtd,totaisMovs};', ctx); return ctx.f; })();

test('só saídas gravadas pelo controle de estoque do mapa podem ser estornadas', () => {
  const s = { id: 's1', destino: 'Expedição', origem: 'RASTREL mapa físico', qtd: 5 };
  assert.equal(F.motivoNaoEstorna(s, [s]), '');
  assert.match(F.motivoNaoEstorna({ ...s, origem: undefined }, []), /anterior/);
  assert.match(F.motivoNaoEstorna({ ...s, live: true }, []), /NFC/);
  assert.match(F.motivoNaoEstorna({ ...s, destino: 'Movimentação interna', tipo: 'interna' }, []), /só saídas/);
  assert.match(F.motivoNaoEstorna({ ...s, tipo: 'correcao' }, []), /só saídas/);
  assert.match(F.motivoNaoEstorna(s, [s, { tipo: 'estorno', estorno_de: 's1' }]), /já estornado/);
});

test('tipos: registros antigos sem campo tipo continuam saídas ou movimentações internas', () => {
  assert.equal(F.tipoMov({ destino: 'Tratamento' }), 'saida');
  assert.equal(F.tipoMov({ destino: 'Movimentação interna' }), 'interna');
  assert.equal(F.tipoMov({ tipo: 'estorno' }), 'estorno');
});

test('quantidade mantém unidade e campos do Excel; quantidade ambígua passa a confirmada', () => {
  const p = { lote: 'X', cultivar: 'C', qtd: '5/19BB', bb: 24, qtd_status: 'ambigua' };
  F.definirQtd(p, 20, 'BB');
  assert.equal(p.qtd, '20BB'); assert.equal(p.bb, 20); assert.equal(p.qtd_status, 'confirmada'); assert.equal(p.raw, 'C X 20BB');
  const s = { qtd: '12SC', sc: 12, bb: 0 }; F.definirQtd(s, 10.5, 'SC');
  assert.equal(s.qtd, '10,5SC'); assert.equal(s.sc, 10.5); assert.equal(s.bb, 0);
});

test('cancelar cadastro: só lote cadastrado no RASTREL e sem movimentação depois', () => {
  const p = { lote: '26S3', cadastrado_no_rastrel: true, cadastrado_em: '2026-12-01T10:00:00Z' };
  assert.equal(F.motivoNaoCancela(p, [{ lote: '26S3', ts: Date.parse('2026-11-30T00:00:00Z') }]), '');
  assert.match(F.motivoNaoCancela(p, [{ lote: '26s3', ts: Date.parse('2026-12-02T00:00:00Z') }]), /movimenta/);
  assert.match(F.motivoNaoCancela({ lote: 'X' }, []), /cadastrados no RASTREL/);
});

test('totais por destino descontam estornos e ignoram correções e cancelamentos', () => {
  const movs = [{ destino: 'Expedição', qtd: 5 }, { tipo: 'estorno', destino: 'Estorno', destino_original: 'Expedição', qtd: 5 },
    { tipo: 'saida', destino: 'Indústria', qtd: 6 }, { tipo: 'correcao', destino: 'Correção', qtd: 2 }, { tipo: 'cancelamento', destino: 'Cancelamento de cadastro', qtd: 7 },
    { destino: 'Movimentação interna', qtd: 9 }];
  assert.deepEqual({ ...F.totaisMovs(movs) }, { 'Expedição|BB': 0, 'Indústria|BB': 6, 'Movimentação interna|BB': 9 });
});

test('tela: Corrigir/Cancelar só para ADMIN e OPERADOR; histórico com Estornar e Refazer', () => {
  const card = trecho('function pilhaCard(', 'function showForm(');
  assert.match(card, /if\(podeCorrigir\(\)\)\{/);
  assert.match(card, /formCorrecao\(\{wh:STATE\.wh,block:CURRENT,p\}\)/);
  assert.match(card, /if\(p\.cadastrado_no_rastrel\)/);
  const pode = trecho('function podeCorrigir(', '\n}');
  assert.match(pode, /p==='ADMIN'\|\|p==='OPERADOR'/);
  const mov = trecho('function renderMov(', 'function openMovForm(');
  assert.match(mov, /if\(pode&&!motivoNaoEstorna\(m,STATE\.movs\)\)/);
  assert.match(mov, /Estornado em/);
  assert.match(mov, /'Correção','Estorno','Cancelamento de cadastro'/);
  for (const f of ['formCorrecao', 'cancelarCadastroUI', 'formEstorno']) assert.match(trecho('function ' + f + '(', '\n}'), /confirm\(|prompt\(/);
});

test('nenhuma função nova apaga documento ou mexe em bags, tags ou movimentacoes NFC', () => {
  const bloco = trecho('/* RASTREL_CORRECAO_V1', 'async function moverLoteFisico(');
  assert.doesNotMatch(bloco, /\.delete\(|collection\('(bags|epcs|movimentacoes)'\)/);
});
