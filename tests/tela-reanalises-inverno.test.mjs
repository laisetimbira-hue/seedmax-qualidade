// Tela Inverno › Reanálises: fonte única é a aba REANÁLISE 25 da planilha
// de análises de inverno (robô → REANALISES_INVERNO; todas as linhas dela
// já são reanálises). A tela mostra SOMENTE o resultado da reanálise:
// sem análise anterior, sem casamento com lote oficial e sem coluna
// legada na linha do lote. Status só o lançado na própria aba.
//
// A reanálise é só exibição: não vira resultado oficial nem muda a classificação.
// Rodar: node --test tests/tela-reanalises-inverno.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function carregar(dados) {
  const ini = html.indexOf('// Resultados laboratoriais do Inverno');
  const fim = html.indexOf('// -------- PADRÕES DE SEMENTES');
  const ini2 = html.indexOf('// -------- REANÁLISES (Inverno) --------');
  const fim2 = html.indexOf('// -------- CULTIVARES --------');
  assert.ok(ini > 0 && fim > ini && ini2 > 0 && fim2 > ini2, 'trechos da tela encontrados');
  const ctx = Object.assign({
    LOCAL_RASTREL_INVERNO: { lotes: {} },
    invBenefEsc: v => v == null ? '' : String(v),
    invUbsDe: r => r.ubs || '__sem_ubs__',
    invUbsRotulo: v => v === '__sem_ubs__' ? 'Sem UBS informada' : v,
    invFmtKg: kg => kg == null ? '—' : kg + ' kg',
    invFmtT: kg => (kg / 1000) + ' t',
  }, dados);
  vm.createContext(ctx);
  vm.runInContext(
    html.slice(ini, fim) + '\n' + html.slice(ini2, fim2) +
    '\nthis.f = { invReanaliseEhColuna, invReanaliseDeRegistro, invReanaliseLinhas, invReanalisePctTxt, invEhGerminacao, invEhVigor, invVigorTexto };',
    ctx);
  return ctx.f;
}

const ABA25 = [
  { fonte: 'REANÁLISE 25', cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1',
    lote: '27AB10', data: '20/12/2026', kg: 14000, ubs: 'SCV', status: 'Aprovado',
    observacao: 'reanalisado', germinacao: 91, vigor: 83, pureza: 98.6,
    analises: { 'OFICIAL GERMINAÇÃO': 91, 'PMS': 31.4 } },
  { fonte: 'REANÁLISE 25', cultura: 'Trigo', cultivar: 'TBIO CALIBRE', categoria: 'S2',
    lote: '27TR99', data: '21/12/2026', kg: null, germinacao: 87, vigor: null, pureza: null, analises: {} },
  { fonte: 'REANÁLISE 25', empresa: 'PGW', cultura: 'Cevada', cultivar: 'BRS CAUE', categoria: 'C2',
    lote: 'PGW01', data: '22/12/2026', kg: 9000, germinacao: 86, vigor: 80, pureza: null, analises: {} },
];
// lote oficial com coluna legada de reanálise: NÃO entra na aba
const OFICIAL_COM_LEGADA = [
  { cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1', lote: '27AB77', kg: 1000,
    germinacao: 88, analises: { 'REANÁLISE GERMINAÇÃO': 95 } },
];

test('aba Reanálises existe no Inverno, sem coluna de análise anterior', () => {
  assert.match(html, /data-inv-aba="reanalises" onclick="showPageInverno\('reanalises', this\)">Reanálises</);
  assert.match(html, /id="page-inverno-reanalises"/);
  assert.match(html, /if \(name === 'reanalises'\) buildInvernoReanalises\(\);/);
  assert.match(html, /Nenhuma reanálise registrada ainda/);
  assert.match(html, /REANÁLISE 25/);
  assert.match(html, /ausência de reanálise não é zero nem reprovação/);
  const aba = html.slice(html.indexOf('id="page-inverno-reanalises"'), html.indexOf('<!-- INVERNO: CULTIVARES -->'));
  assert.doesNotMatch(aba, /anterior/i);
  assert.match(aba, /<th class="num">Germinação<\/th>/);
  assert.match(aba, /<th class="num">Vigor<\/th>/);
  assert.match(aba, /<th class="num col-hide-mobile">Pureza<\/th>/);
});

test('só o resultado da reanálise: todos os registros da aba, sem anterior nem casamento', () => {
  const f = carregar({ REANALISES_INVERNO: ABA25, LOTS_INVERNO: OFICIAL_COM_LEGADA });
  const linhas = f.invReanaliseLinhas();
  assert.deepEqual([...linhas.map(x => x.l.lote)], ['27AB10', '27TR99', 'PGW01']);
  assert.ok(linhas.every(x => !('anterior' in x)));
  assert.equal(linhas[0].rean.germinacao.valor, 91);
  assert.equal(linhas[0].rean.vigor.valor, 83);
  assert.equal(linhas[0].rean.pureza.valor, 98.6);
  assert.equal(linhas[0].rean.data.valor, '20/12/2026');
  assert.equal(linhas[0].l.status, 'Aprovado');
  assert.equal(linhas[1].rean.vigor, null);
  assert.equal(f.invReanalisePctTxt(linhas[0].l, linhas[0].rean.germinacao), '91%');
  assert.equal(f.invReanalisePctTxt(linhas[1].l, linhas[1].rean.vigor), '—');
});

test('produção própria e prestação segregadas pela própria aba; filtros separam', () => {
  const f = carregar({ REANALISES_INVERNO: ABA25 });
  const linhas = f.invReanaliseLinhas();
  assert.deepEqual([...linhas.map(x => x.origem)], ['propria', 'propria', 'prestacao']);
  assert.equal(linhas[0].origemTxt, 'Produção própria');
  assert.equal(linhas[2].origemTxt, 'Prestação · PGW');
  assert.deepEqual([...linhas.filter(x => x.l.cultura === 'Trigo').map(x => x.l.lote)], ['27TR99']);
  assert.equal(linhas[0].ubs, 'SCV');
});

test('sem conjunto da aba (robô ainda não publicou): lista vazia, legada não entra', () => {
  const f = carregar({ LOTS_INVERNO: OFICIAL_COM_LEGADA });
  assert.equal(f.invReanaliseLinhas().length, 0);
});

test('reanálise nunca vira resultado oficial', () => {
  const f = carregar({});
  assert.equal(f.invReanaliseEhColuna('REANÁLISE GERMINAÇÃO'), true);
  assert.equal(f.invEhGerminacao('REANÁLISE GERMINAÇÃO'), false);
  assert.equal(f.invEhVigor('REANÁLISE VIGOR'), false);
  assert.equal(f.invVigorTexto({ analises: { 'REANÁLISE VIGOR': 83 } }), '—');
  assert.equal(f.invVigorTexto({ analises: { 'OFICIAL VIGOR': 79, 'REANÁLISE VIGOR': 83 } }), '79%');
});
