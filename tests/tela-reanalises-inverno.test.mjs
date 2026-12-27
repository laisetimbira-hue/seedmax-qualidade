// Tela Inverno › Reanálises: fonte principal é a aba REANÁLISE 25 da
// planilha de análises de inverno (robô → REANALISES_INVERNO; todas as
// linhas dela já são reanálises). Anterior × reanálise lado a lado quando
// o lote casa com o oficial; sem casamento, só a reanálise. Coluna de
// reanálise na linha do lote oficial continua valendo, sem duplicar.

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
    '\nthis.f = { invReanaliseEhColuna, invReanaliseDe, invReanaliseDeRegistro, invReanaliseLinhas, invReanalisePctTxt, invEhGerminacao, invEhVigor, invVigorTexto };',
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
  assert.match(html, /REANÁLISE 25/);
  assert.match(html, /ausência de reanálise não é zero nem reprovação/);
});

test('lote com reanálise: anterior e reanálise lado a lado; sem reanálise não entra', () => {
  const f = carregar({ LOTS_INVERNO: PROPRIA, LOTS_SERVICO_INVERNO: SERVICO, invServico: () => SERVICO });
  const linhas = f.invReanaliseLinhas();
  assert.deepEqual([...(linhas.map(x => x.l.lote))], ['27AB10', 'PGW01']);   // 27TR01 sem reanálise fica fora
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
  assert.deepEqual([...(linhas.map(x => x.origem))], ['propria', 'prestacao']);
  assert.equal(linhas[0].origemTxt, 'Produção própria');
  assert.equal(linhas[1].origemTxt, 'Prestação · PGW');
  assert.deepEqual([...(linhas.filter(x => x.origem === 'propria').map(x => x.l.lote))], ['27AB10']);
});

test('sem nenhuma reanálise registrada: lista vazia (estado vazio da tela)', () => {
  const f = carregar({ LOTS_INVERNO: [PROPRIA[1]], LOTS_SERVICO_INVERNO: [], invServico: () => [] });
  assert.equal(f.invReanaliseLinhas().length, 0);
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

const ABA25 = [
  // casa com o lote oficial 27AB10 (produção própria)
  { fonte: 'REANÁLISE 25', cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1',
    lote: '27AB10', data: '20/12/2026', kg: 14000, germinacao: 91, vigor: 83, pureza: 98.6,
    analises: { 'OFICIAL GERMINAÇÃO': 91, 'PMS': 31.4 } },
  // sem lote oficial correspondente: mostra só a reanálise
  { fonte: 'REANÁLISE 25', cultura: 'Trigo', cultivar: 'TBIO CALIBRE', categoria: 'S2',
    lote: '27TR99', data: '21/12/2026', kg: null, germinacao: 87, vigor: null, pureza: null, analises: {} },
  // prestação, casa com o lote PGW01
  { fonte: 'REANÁLISE 25', empresa: 'PGW', cultura: 'Cevada', cultivar: 'BRS CAUE', categoria: 'C2',
    lote: 'PGW01', data: '22/12/2026', kg: 9000, germinacao: 86, vigor: 80, pureza: null, analises: {} },
];

test('aba REANÁLISE 25: todos os registros entram; anterior só quando casa com o lote oficial', () => {
  const f = carregar({ LOTS_INVERNO: PROPRIA, LOTS_SERVICO_INVERNO: SERVICO,
    REANALISES_INVERNO: ABA25, invServico: () => SERVICO });
  const linhas = f.invReanaliseLinhas();
  // 3 da aba + nenhuma duplicata da coluna legada do 27AB10/PGW01
  assert.deepEqual([...linhas.map(x => x.l.lote)], ['27AB10', '27TR99', 'PGW01']);
  assert.equal(linhas[0].anterior.germinacao, 88);            // anterior oficial
  assert.equal(linhas[0].rean.germinacao.valor, 91);          // reanálise da aba
  assert.equal(linhas[0].rean.data.valor, '20/12/2026');
  assert.equal(linhas[0].origemTxt, 'Produção própria');
  assert.equal(linhas[1].anterior, null);                     // sem casamento: sem anterior inventado
  assert.equal(linhas[1].rean.germinacao.valor, 87);
  assert.equal(linhas[1].rean.vigor, null);                   // ausência ≠ zero
  assert.equal(linhas[2].origem, 'prestacao');
  assert.equal(linhas[2].origemTxt, 'Prestação · PGW');
  assert.equal(linhas[2].anterior.germinacao, 84);
  // filtros por origem/cultura separam como antes
  assert.deepEqual([...linhas.filter(x => x.origem === 'propria').map(x => x.l.lote)], ['27AB10', '27TR99']);
  assert.deepEqual([...linhas.filter(x => x.l.cultura === 'Trigo').map(x => x.l.lote)], ['27TR99']);
});

test('sem conjunto da aba (robô ainda não publicou): coluna legada continua aparecendo', () => {
  const f = carregar({ LOTS_INVERNO: PROPRIA, LOTS_SERVICO_INVERNO: SERVICO, invServico: () => SERVICO });
  assert.deepEqual([...f.invReanaliseLinhas().map(x => x.l.lote)], ['27AB10', 'PGW01']);
});
