// Central de Lotes / Início: Indústria separada da Expedição (sem navegador).
// Rodar: node --test tests/tela-central-industria.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const trecho = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };

const et = (estado) => ({ estado, texto: '' });
const lote = (id, expedicao, rastrel) => ({
  lotId: id, _n: { DIVERGENCIA: 0, AVISO: 0, PENDENCIA: 0 }, situacao: 'PRONTO', lastUpdate: '2026-12-08',
  etapas: { qualidade: et('CONCLUIDO'), tsi: et('CONCLUIDO'), rastrel: et('CONCLUIDO'), expedicao: et(expedicao) }, rastrel,
});
const CENTRAL = [
  lote('A', 'INDUSTRIA', { bags: 20, expedidos: 0, industria: 20, emEstoque: 0 }),     // todo para a indústria
  lote('B', 'CONCLUIDO', { bags: 20, expedidos: 20, industria: 0, emEstoque: 0 }),     // todo expedido
  lote('C', 'MISTO', { bags: 20, expedidos: 15, industria: 5, emEstoque: 0 }),         // misto, sem saldo
  lote('D', 'EM_ANDAMENTO', { bags: 20, expedidos: 0, industria: 4, emEstoque: 16 }),   // indústria parcial, com estoque
  lote('E', 'PENDENTE', { bags: 10, expedidos: 0, emEstoque: 10 }),                     // documento antigo, sem campo industria
];

function home() {
  const els = {};
  const ctx = {
    CENTRAL, document: { getElementById: id => (els[id] = els[id] || { innerHTML: '', textContent: '' }) },
  };
  vm.createContext(ctx);
  vm.runInContext(trecho('function renderHome() {', 'function renderModulosHome() {') +
    trecho('const HOME_FILTROS = {', 'function homeAbrir(') + '\nthis.HF=HOME_FILTROS;', ctx);
  ctx.renderHome();
  return { els, HF: ctx.HF };
}
const card = (h, chave) => {
  const m = h.match(new RegExp('data-home="' + chave + '"><div class="label">([^<]*)</div><div class="value">([^<]*)</div><div class="sub">([^<]*)</div>'));
  assert.ok(m, 'card ' + chave); return { label: m[1], value: m[2], sub: m[3] };
};

test('Início: indicadores de Expedição e Indústria separados', () => {
  const { els } = home();
  const k = els['home-kpis'].innerHTML;
  assert.deepEqual(card(k, 'expedicao'), { label: 'Expedição', value: '2', sub: '1 expedidos por completo · 1 destinação mista · 35 bags' });
  assert.deepEqual(card(k, 'industria'), { label: 'Indústria', value: '3', sub: '1 destinados por completo · 29 bags' });
});

test('lote todo para a indústria não conta como "expedido por completo"', () => {
  const { els } = home();
  const f = els['home-fluxo'].innerHTML;
  const exp = f.slice(f.indexOf('<h3>EXPEDIÇÃO</h3>'));
  assert.match(exp, /<div class="grande">1<\/div><div class="rot">lotes expedidos por completo de 5<\/div>/);
  assert.match(exp, /Concluído — Expedição<\/span><b>1<\/b>/);
  assert.match(exp, /Em andamento<\/span><b>1<\/b>/);
  assert.match(exp, /Pendente<\/span><b>1<\/b>/);
  // nas outras etapas o rótulo continua "Concluído"
  assert.match(f.slice(0, f.indexOf('<h3>EXPEDIÇÃO</h3>')), /<i class="e-CONCLUIDO"><\/i>Concluído<\/span>/);
  assert.doesNotMatch(f.slice(0, f.indexOf('<h3>EXPEDIÇÃO</h3>')), /Concluído — Expedição/);
  assert.match(exp, /Concluído — Destinação mista<\/span><b>1<\/b>/);
  assert.match(exp, /Destinado à Indústria<\/span><b>1<\/b>/);
  assert.match(exp, /class="e-MISTO"/);
  assert.match(exp, /class="e-INDUSTRIA"/);
  // as outras etapas não ganham o estado Indústria
  assert.doesNotMatch(f.slice(0, f.indexOf('<h3>EXPEDIÇÃO</h3>')), /INDUSTRIA|Indústria/);
});

test('filtro do card Indústria e linha do tempo', () => {
  const { HF } = home();
  assert.deepEqual(CENTRAL.filter(HF.industria.fn).map(x => x.lotId), ['A', 'C', 'D']);
  assert.deepEqual(CENTRAL.filter(HF.expedicao.fn).map(x => x.lotId), ['B', 'C']);
  assert.match(html, /INDUSTRIA: \['🏭', 'Destinado à Indústria'\], MISTO: \['✓', 'Concluído — Destinação mista'\]/);
  assert.match(html, /\.s-MISTO \.cl-tl-dot/);
  assert.match(html, /\.s-INDUSTRIA \.cl-tl-dot/);
  assert.match(html, /kv\('Expedidos', r\.expedidos\) \+ kv\('Indústria', r\.industria \|\| 0\)/);
});
