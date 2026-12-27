// Tela Inverno › Reanálises: lotes com reanálise registrada na planilha de
// análises (colunas REANÁLISE GERMINAÇÃO/VIGOR/PUREZA em l.analises),
// anterior × reanálise lado a lado, produção própria e prestação segregadas.
// A reanálise é só exibição: não vira resultado oficial nem muda a classificação.
// Rodar: node --test tests/tela-reanalises-inverno.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function carregar(dados) {
  // trecho das análises do Inverno (helpers) + bloco da aba Reanálises
  const ini = html.indexOf('// Resultados laboratoriais do Inverno');
  const fim = html.indexOf('// -------- PADRÕES DE SEMENTES');
  const ini2 = html.indexOf('// -------- REANÁLISES (Inverno) --------');
  const fim2 = html.indexOf('// -------- CULTIVARES --------');
  assert.ok(ini > 0 && fim > ini && ini2 > 0 && fim2 > ini2, 'trechos da tela encontrados');
  const ctx = Object.assign({
    LOCAL_RASTREL_INVERNO: { lotes: {} },
    invBenefEsc: v => v == null ? '' : String(v),
    invUbsDe: () => '__sem_ubs__',
    invUbsRotulo: v => v === '__sem_ubs__' ? 'Sem UBS informada' : v,
    invServicoEmpresa: l => l.empresa || 'PGW',
    pesoLoteInverno: l => ({ kg: l.kg || null }),
    invFmtKg: kg => kg == null ? '—' : kg + ' kg',
    invFmtT: kg => (kg / 1000) + ' t',
    invStatusCelulaCurta: () => '<status>',
    aveiaPureza: l => {
      const e = Object.entries(l.analises || {}).find(([k]) => /PUREZA/.test(k) && !/REAN/.test(k));
      return e ? { valor: e[1] } : { falta: true };
    },
  }, dados);
  vm.createContext(ctx);
  vm.runInContext(
    html.slice(ini, fim) + '\n' + html.slice(ini2, fim2) +
    '\nthis.f = { invReanaliseEhColuna, invReanaliseDe, invReanaliseLinhas, invReanalisePctTxt, invEhGerminacao, invEhVigor, invVigorTexto };',
    ctx);
  return ctx.f;
}

const PROPRIA = [
  { cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1', lote: '27AB10', kg: 14000, germinacao: 88,
    analises: { 'OFICIAL GERMINAÇÃO': 88, 'OFICIAL VIGOR': 79, 'PUREZA': 98.4, 'REANÁLISE GERMINAÇÃO': 91, 'REANÁLISE VIGOR': 83 } },
  { cultura: 'Trigo', cultivar: 'TBIO CALIBRE', categoria: 'S2', lote: '27TR01', kg: 20000, germinacao: 93,
    analises: { 'OFICIAL GERMINAÇÃO': 93, 'OFICIAL VIGOR': 88 } },
];
const SERVICO = [
  { empresa: 'PGW', cultura: 'Cevada', cultivar: 'BRS CAUE', categoria: 'C2', lote: 'PGW01', kg: 9000, germinacao: 84,
    analises: { 'OFICIAL GERMINAÇÃO': 84, 'REANÁLISE GERMINAÇÃO': 86, 'DATA REANÁLISE': '20/12/2026' } },
];

test('aba Reanálises existe no Inverno, ligada no showPageInverno, com estado vazio que ensina o lançamento', () => {
  assert.match(html, /data-inv-aba="reanalises" onclick="showPageInverno\('reanalises', this\)">Reanálises</);
  assert.match(html, /id="page-inverno-reanalises"/);
  assert.match(html, /if \(name === 'reanalises'\) buildInvernoReanalises\(\);/);
  assert.match(html, /Nenhuma reanálise registrada ainda/);
  assert.match(html, /REANÁLISE GERMINAÇÃO/);
  assert.match(html, /ausência de reanálise não é zero nem reprovação/);
});

test('lote com reanálise: anterior e reanálise lado a lado; sem reanálise não entra', () => {
  const f = carregar({ LOTS_INVERNO: PROPRIA, LOTS_SERVICO_INVERNO: SERVICO, invServico: () => SERVICO });
  const linhas = f.invReanaliseLinhas();
  assert.deepEqual(linhas.map(x => x.l.lote), ['27AB10', 'PGW01']);   // 27TR01 sem reanálise fica fora
  const r = linhas[0].rean;
  assert.equal(r.germinacao.valor, 91);
  assert.equal(r.vigor.valor, 83);
  assert.equal(r.pureza, null);                                        // ausência ≠ zero
  assert.equal(f.invReanalisePctTxt(linhas[0].l, r.germinacao), '91%');
  assert.equal(f.invReanalisePctTxt(linhas[0].l, r.pureza), '—');
  assert.equal(linhas[1].rean.data.valor, '20/12/2026');
});

test('produção própria e prestação segregadas e rotuladas; filtro por origem separa', () => {
  const f = carregar({ LOTS_INVERNO: PROPRIA, LOTS_SERVICO_INVERNO: SERVICO, invServico: () => SERVICO });
  const linhas = f.invReanaliseLinhas();
  assert.deepEqual(linhas.map(x => x.origem), ['propria', 'prestacao']);
  assert.equal(linhas[0].origemTxt, 'Produção própria');
  assert.equal(linhas[1].origemTxt, 'Prestação · PGW');
  assert.deepEqual(linhas.filter(x => x.origem === 'propria').map(x => x.l.lote), ['27AB10']);
});

test('sem nenhuma reanálise registrada: lista vazia (estado vazio da tela)', () => {
  const f = carregar({ LOTS_INVERNO: [PROPRIA[1]], LOTS_SERVICO_INVERNO: [], invServico: () => [] });
  assert.deepEqual(f.invReanaliseLinhas(), []);
  assert.equal(f.invReanaliseDe(PROPRIA[1]), null);
  assert.equal(f.invReanaliseDe({ analises: {} }), null);
});

test('reanálise nunca vira resultado oficial: germinação/vigor da classificação ignoram a coluna', () => {
  const f = carregar({ LOTS_INVERNO: [], LOTS_SERVICO_INVERNO: [], invServico: () => [] });
  assert.equal(f.invReanaliseEhColuna('REANÁLISE GERMINAÇÃO'), true);
  assert.equal(f.invReanaliseEhColuna('GERMINAÇÃO REANÁLISE'), true);
  assert.equal(f.invReanaliseEhColuna('OFICIAL GERMINAÇÃO'), false);
  assert.equal(f.invEhGerminacao('REANÁLISE GERMINAÇÃO'), false);
  assert.equal(f.invEhVigor('REANÁLISE VIGOR'), false);
  // lote só com vigor de reanálise: vigor oficial continua "não analisado"
  assert.equal(f.invVigorTexto({ analises: { 'REANÁLISE VIGOR': 83 } }), '—');
  assert.equal(f.invVigorTexto(PROPRIA[0]), '79%');   // oficial, não os 83 da reanálise
});
