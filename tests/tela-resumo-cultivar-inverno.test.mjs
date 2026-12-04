// Tela Inverno › Visão Geral: resumo em cards por cultivar, agrupados por cultura (sem navegador).
// Rodar: node --test tests/tela-resumo-cultivar-inverno.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function trecho(ini, fim) {
  const a = html.indexOf(ini), b = html.indexOf(fim, a + 1);
  assert.ok(a > 0 && b > a, 'trecho não encontrado: ' + ini);
  return html.slice(a, b);
}

// DOM mínimo: só o que a Visão Geral e os filtros de Lotes Detalhados usam
function elementoSelect() {
  return {
    value: '', options: [{ value: '' }],
    remove(i) { this.options.splice(i, 1); if (!this.options.some(o => o.value === this.value)) this.value = ''; },
    appendChild(o) { this.options.push(o); },
  };
}
function carregar(lotes, pesos = {}) {
  const els = {
    'inverno-overview-cultivares': { innerHTML: '' },
    'inverno-lotes-search': { value: 'xyz' },
    'inverno-lotes-status': { value: 'Pendente' },
    'inverno-lotes-cultura': elementoSelect(),
    'inverno-lotes-cultivar': elementoSelect(),
  };
  const ctx = {
    document: {
      getElementById: id => els[id] || null,
      createElement: () => ({ value: '', textContent: '' }),
    },
    LOTS_INVERNO: lotes,
    paginas: [],
  };
  vm.createContext(ctx);
  vm.runInContext(
    trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('function invNormTxt(v)', '\nfunction invIndiceOrigem') + '\n' +
    'function pesoLoteInverno(l) { return PESOS[l.lote] || { kg: null }; }\n' +
    // status de qualidade calculado (invStatusQualidade) é testado à parte; aqui o lote traz o status pronto
    'function invStatusTxt(l) { return l.status || "Aguardando resultados"; }\n' +
    trecho('function invFmtT(kg)', '\n') + '\n' +
    trecho('// ---- Resumo por cultivar (Visão Geral) ----', 'function invIrLotesPendentes') +
    trecho('function preencherCultivarInvernoLotes()', 'function sortTableInvernoLotes') +
    'function renderInvernoLotesTable() {}\n' +
    'function buildInvernoLotes() { const s = document.getElementById("inverno-lotes-cultura"); while (s.options.length > 1) s.remove(1);' +
    ' [...new Set(LOTS_INVERNO.map(l => l.cultura))].forEach(c => s.appendChild({ value: c })); preencherCultivarInvernoLotes(); filteredInvernoLotes = LOTS_INVERNO.slice(); }\n' +
    'function showPageInverno(n) { paginas.push(n); if (n === "lotes") buildInvernoLotes(); }\n' +
    'let filteredInvernoLotes = [];\n' +
    'this.f = { invResumoCultivares, invRenderResumoCultivares, invIrLotesCultivar, invEhProducaoPropria, filtrados: () => filteredInvernoLotes };',
    Object.assign(ctx, { PESOS: pesos }));
  return { f: ctx.f, els, ctx };
}

const LOTES = [
  { lote: 'T1', cultura: 'TRIGO', cultivar: 'TBIO AUDAZ', status: 'Aprovado', germinacao: 92 },
  { lote: 'T2', cultura: 'TRIGO', cultivar: 'TBIO AUDAZ', status: 'Reprovado', germinacao: 70 },
  { lote: 'T3', cultura: 'TRIGO', cultivar: 'TBIO AUDAZ', status: null, germinacao: null },
  { lote: 'T4', cultura: 'TRIGO', cultivar: 'ORS 1403', status: 'Aprovado', germinacao: 95 },
  { lote: 'A1', cultura: 'AVEIA', cultivar: 'IPR AFRODITE', status: null, germinacao: null },
  { lote: 'P1', cultura: 'TRIGO', cultivar: 'TBIO AUDAZ', status: 'Aprovado', germinacao: 99, empresa: 'PGW' },
  { lote: 'B1', cultura: 'CEVADA', cultivar: 'ABI VALENTE', status: 'Aprovado', germinacao: 98, origem: 'AMBEV' },
];
const PESOS = { T1: { kg: 10000 }, T2: { kg: 5000 }, T3: { kg: null }, T4: { kg: 2000 }, A1: { kg: 30000 }, P1: { kg: 99999 }, B1: { kg: 99999 } };

test('agrupa por cultura e por cultivar, ordenado por volume, só Produção própria', () => {
  const { f } = carregar(LOTES, PESOS);
  const r = JSON.parse(JSON.stringify(f.invResumoCultivares(LOTES, l => PESOS[l.lote])));
  assert.deepEqual(r.map(c => c.cultura), ['AVEIA', 'TRIGO']);            // CEVADA (AMBEV) fora
  const trigo = r[1];
  assert.equal(trigo.lotes, 4);                                            // lote PGW fora
  assert.equal(trigo.kg, 17000);
  assert.deepEqual(trigo.cultivares.map(g => g.cultivar), ['TBIO AUDAZ', 'ORS 1403']);
  const audaz = trigo.cultivares[0];
  assert.equal(audaz.lotes, 3);
  assert.equal(audaz.kg, 15000);
  assert.equal(audaz.semPeso, 1);
  assert.deepEqual([audaz.aprov, audaz.reprov, audaz.pend], [1, 1, 1]);
  assert.equal(audaz.germMedia, 81);                                       // média só dos que têm resultado
  assert.equal(r[0].cultivares[0].germMedia, null);
});

test('PGW e AMBEV não entram; lote sem marca é Produção própria', () => {
  const { f } = carregar([]);
  assert.equal(f.invEhProducaoPropria({}), true);
  assert.equal(f.invEhProducaoPropria({ origem: 'Produção própria' }), true);
  assert.equal(f.invEhProducaoPropria({ empresa: 'PGW' }), false);
  assert.equal(f.invEhProducaoPropria({ empresa: 'ambev' }), false);
  assert.equal(f.invEhProducaoPropria({ origem: 'Prestação de serviço' }), false);
});

test('não altera os lotes (só leitura)', () => {
  const { f } = carregar([]);
  const copia = JSON.parse(JSON.stringify(LOTES));
  f.invResumoCultivares(LOTES, l => PESOS[l.lote]);
  assert.deepEqual(JSON.parse(JSON.stringify(LOTES)), copia);
});

test('renderiza seção por cultura e um card por cultivar, com números, status e barra', () => {
  const { f, els } = carregar(LOTES, PESOS);
  f.invRenderResumoCultivares(LOTES);
  const h = els['inverno-overview-cultivares'].innerHTML;
  assert.equal((h.match(/class="inv-res-cultura"/g) || []).length, 2);
  assert.equal((h.match(/class="inv-res-card"/g) || []).length, 3);
  assert.ok(h.indexOf('>AVEIA<') < h.indexOf('>TRIGO<'));
  assert.ok(!h.includes('ABI VALENTE') && !h.includes('CEVADA'));
  const card = h.slice(h.indexOf('TBIO AUDAZ'), h.indexOf('ORS 1403'));
  assert.match(card, /<b>3<\/b> lotes/);
  assert.match(card, /<b>15 t<\/b>/);
  assert.match(card, /Germ\. média <b>81%<\/b>/);
  assert.match(card, /1 sem peso/);
  assert.match(card, /1 aprov\.<\/span><span class="no">1 reprov\.<\/span><span class="pend">1 aguard\./);
  assert.equal((card.match(/width:33\.33%/g) || []).length, 3);
  assert.match(h, /aguardando/);                                         // AVEIA sem resultado
});

test('nomes são escapados', () => {
  const ls = [{ lote: 'X', cultura: 'TRIGO', cultivar: '<img src=x onerror=1>"', status: null }];
  const { f, els } = carregar(ls, {});
  f.invRenderResumoCultivares(ls);
  const h = els['inverno-overview-cultivares'].innerHTML;
  assert.ok(!h.includes('<img'));
  assert.ok(h.includes('&lt;img'));
});

test('sem lotes: mensagem vazia', () => {
  const { f, els } = carregar([]);
  f.invRenderResumoCultivares([]);
  assert.match(els['inverno-overview-cultivares'].innerHTML, /Sem lotes de Inverno ainda/);
});

test('clique no card abre Lotes Detalhados filtrado por cultura e cultivar', () => {
  const { f, els, ctx } = carregar(LOTES, PESOS);
  f.invRenderResumoCultivares(LOTES);
  const h = els['inverno-overview-cultivares'].innerHTML;
  const i = Number(h.slice(h.indexOf('ORS 1403') - 400).match(/invIrLotesCultivar\((\d+)\)/)[1]);
  f.invIrLotesCultivar(i);
  assert.deepEqual([...ctx.paginas], ['lotes']);
  assert.equal(els['inverno-lotes-cultura'].value, 'TRIGO');
  assert.equal(els['inverno-lotes-cultivar'].value, 'ORS 1403');
  assert.equal(els['inverno-lotes-search'].value, '');
  assert.equal(els['inverno-lotes-status'].value, '');
  assert.deepEqual(f.filtrados().map(l => l.lote), ['T4']);
});

test('marcação: tabela por cultura saiu, container dos cards e grade 3/2/1 presentes', () => {
  const pg = trecho('<div class="page active" id="page-inverno-overview">', '<!-- INVERNO: LOTES DETALHADOS -->');
  assert.ok(pg.includes('id="inverno-overview-cultivares"'));
  assert.ok(!pg.includes('inverno-overview-tbody'));
  assert.ok(!html.includes("getElementById('inverno-overview-tbody')"));
  assert.match(html, /\.inv-res-grid \{ display: grid; grid-template-columns: 1fr;/);
  assert.match(html, /@media \(min-width: 640px\) \{ \.inv-res-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \} \}/);
  assert.match(html, /@media \(min-width: 1024px\) \{ \.inv-res-grid \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \} \}/);
});

test('nada recorta o texto do resumo: painel com padding próprio e sem overflow:hidden', () => {
  // causa do corte: .panel padrão tem overflow:hidden e padding 0; o título e os cards encostavam na borda que recorta
  assert.match(html, /<div class="panel inv-res-panel">\s*<h3 style="margin:0 0 12px;line-height:1\.3;/);
  const painel = html.match(/\.inv-res-panel \{([^}]*)\}/)[1];
  assert.match(painel, /padding: 16px 18px 18px/);
  assert.match(painel, /overflow: visible/);
  assert.match(html, /@media \(max-width: 639px\) \{ \.inv-res-panel \{ padding: 14px 12px 14px; \} \}/);
  assert.ok(html.indexOf('.inv-res-panel {') > html.indexOf('  .panel {'), '.inv-res-panel precisa vir depois de .panel');
  // nenhum elemento de texto da seção recorta o próprio conteúdo
  for (const cls of ['inv-res-nome', 'inv-res-cab h4', 'inv-res-ir']) {
    const regra = html.match(new RegExp('\\.' + cls.replace(' ', ' ') + ' \\{([^}]*)\\}'))[1];
    assert.ok(!/overflow:\s*hidden|white-space:\s*nowrap.*text-overflow|line-clamp/.test(regra), cls);
    assert.match(regra, /line-height: 1\.3/, cls);
  }
  assert.match(html, /@media \(max-width: 639px\) \{ \.inv-res-nome \{ font-size: 0\.95rem; \} \}/);
});

test('bloco do dashboard continua com sintaxe válida', () => {
  const blocos = [...html.matchAll(/<script type="text\/seedmax-app">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const bloco = blocos.find(b => b.includes('function invRenderResumoCultivares('));
  assert.ok(bloco);
  assert.doesNotThrow(() => new vm.Script(bloco));
});

test('condicional e revisão técnica contados à parte, com cor própria na barra', () => {
  const ls = [
    { lote: 'C1', cultura: 'TRIGO', cultivar: 'X', status: 'Condicional', germinacao: 85 },
    { lote: 'C2', cultura: 'TRIGO', cultivar: 'X', status: 'Revisão técnica', germinacao: 95 },
    { lote: 'C3', cultura: 'TRIGO', cultivar: 'X', status: 'Aprovado', germinacao: 95 },
    { lote: 'C4', cultura: 'TRIGO', cultivar: 'X', status: null, germinacao: null },
  ];
  const { f, els } = carregar(ls, {});
  const g = JSON.parse(JSON.stringify(f.invResumoCultivares(ls, () => ({ kg: 1000 }))))[0].cultivares[0];
  assert.deepEqual([g.aprov, g.cond, g.reprov, g.rev, g.pend], [1, 1, 0, 1, 1]);
  f.invRenderResumoCultivares(ls);
  const h = els['inverno-overview-cultivares'].innerHTML;
  assert.match(h, /<span class="cond">1 cond\.<\/span>/);
  assert.match(h, /<span class="rev">1 revisão<\/span>/);
  assert.match(h, /<span class="cond" style="width:25\.00%"><\/span>/);
  assert.match(h, /1 condicional, 0 reprovados, 1 em revisão técnica, 1 aguardando resultados/);
});
