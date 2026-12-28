// Tela Inverno › Reanálises: fonte única é a aba REANÁLISE 25 da planilha
// de análises de inverno (robô → REANALISES_INVERNO; todas as linhas dela
// já são reanálises). A tela mostra SOMENTE o resultado da reanálise:
// sem análise anterior, sem casamento com lote oficial e sem coluna
// legada na linha do lote. Status calculado dos dados da reanálise, com
// os mesmos critérios do Inverno; coluna STATUS da planilha é só reserva.
//
// A reanálise é só exibição: não vira resultado oficial nem muda a classificação.
// Rodar: node --test tests/tela-reanalises-inverno.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function carregar(dados) {
  const ini = html.indexOf('// Resultados laboratoriais do Inverno na mesma linha');
  const fim = html.indexOf('// -------- LOTES DETALHADOS --------');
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
    '\nthis.f = { invReanaliseEhColuna, invReanaliseDeRegistro, invReanaliseLinhas, invReanalisePctTxt, invReanaliseStatus, invReanaliseStatusHtml, invReanaliseDetalheHtml, invToggleReanalise, invEhGerminacao, invEhVigor, invVigorTexto };',
    ctx);
  return ctx.f;
}

const ABA25 = [
  { fonte: 'REANÁLISE 25', cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1',
    lote: '27AB10', data: '20/12/2026', kg: 14000, ubs: 'SCV', status: 'Aprovado',
    observacao: 'reanalisado', germinacao: 91, vigor: 83, pureza: 98.6,
    analises: { 'OFICIAL GERMINAÇÃO': 91, 'OFICIAL VIGOR': 83, 'PUREZA': 98.6, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600, 'PMS': 31.4 } },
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

test('origem só na segregação interna, sem exibição na aba', () => {
  const f = carregar({ REANALISES_INVERNO: ABA25 });
  const linhas = f.invReanaliseLinhas();
  assert.deepEqual([...linhas.map(x => x.origem)], ['propria', 'propria', 'prestacao']);
  assert.ok(linhas.every(x => !('origemTxt' in x)));
  const aba = html.slice(html.indexOf('id="page-inverno-reanalises"'), html.indexOf('<!-- INVERNO: CULTIVARES -->'));
  assert.doesNotMatch(aba, /Origem|Produção própria|Prestação/);
  assert.doesNotMatch(html, /inverno-rean-origem|origemTxt/);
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

const aveiaRean = (germ, vigor, pureza, extra = {}) => ({
  fonte: 'REANÁLISE 25', cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', lote: 'X',
  germinacao: germ, vigor, pureza,
  analises: { ...(vigor != null ? { 'OFICIAL VIGOR': vigor } : {}),
    ...(pureza != null ? { 'PUREZA': pureza } : {}), 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600 },
  ...extra,
});

test('status calculado da reanálise, mesmos critérios do Inverno', () => {
  const f = carregar({ REANALISES_INVERNO: ABA25 });
  const linhas = f.invReanaliseLinhas();
  assert.equal(linhas[0].status.status, 'Aprovado');            // germ 91, vigor 83, pureza/DOSN ok
  assert.equal(linhas[0].status.fonte, 'calculado');
  assert.notEqual(linhas[1].status.status, 'Reprovado');        // sem pureza/DOSN: pendente, não reprova
  assert.match(linhas[1].status.status, /Aguardando|Revisão/);
  assert.equal(f.invReanaliseStatus(aveiaRean(85, 85, 99)).status, 'Condicional');
  const rep = f.invReanaliseStatus(aveiaRean(70, 85, 99));
  assert.equal(rep.status, 'Reprovado');
  assert.match(rep.motivo, /Germinação: 70%/);
  assert.equal(f.invReanaliseStatus(aveiaRean(95, 70, 99)).status, 'Reprovado');  // vigor abaixo de 80
});

test('dado faltante nunca reprova nem deixa status vazio', () => {
  const f = carregar({});
  const semNada = f.invReanaliseStatus({ cultura: 'Trigo', cultivar: 'TBIO CALIBRE', categoria: 'S2', lote: 'Y', analises: {} });
  assert.match(semNada.status, /Aguardando|Revisão/);
  assert.ok(semNada.motivo.length > 0);
});

test('coluna STATUS da planilha: reserva sem dado, calculado prevalece com dado', () => {
  const f = carregar({});
  const reserva = f.invReanaliseStatus({ cultura: 'Trigo', lote: 'Y', status: 'Aprovado', analises: {} });
  assert.equal(reserva.status, 'Aprovado');
  assert.equal(reserva.fonte, 'planilha');
  const divergente = f.invReanaliseStatus(aveiaRean(70, 85, 99, { status: 'Aprovado' }));
  assert.equal(divergente.status, 'Reprovado');
  assert.equal(divergente.fonte, 'calculado');
  assert.equal(divergente.lancado, 'Aprovado');
});

// Regressão 27/12/2026: 9 de 11 lotes em Revisão técnica indevida na tela
// publicada (nabo sem padrão pelo nome da cultura; IPR Suprema sem aptidão;
// DOSN travada pela massa não lançada na aba REANÁLISE 25).
const naboRean = (germ, vigor, pureza) => ({
  fonte: 'REANÁLISE 25', cultura: 'NABO FORRAGEIRO', cultivar: 'PÉ DE PATO', categoria: 'S2',
  lote: '26N336', germinacao: germ, vigor, pureza,
  analises: { 'OFICIAL VIGOR': vigor, 'PUREZA': pureza, 'OUTRAS ESPECIES': 0 },
});
const supremaRean = (germ, vigor, pureza, extra = {}) => ({
  fonte: 'REANÁLISE 25', cultura: 'AVEIA BRANCA', cultivar: 'IPR Suprema', categoria: 'S1',
  lote: '26AB310', germinacao: germ, vigor, pureza,
  analises: { 'OFICIAL VIGOR': vigor, 'PUREZA': pureza, 'OUTRAS ESPECIES': 0 },
  ...extra,
});

test('nabo forrageiro S2: padrão cadastrado aplicado pelo nome lançado, sem MASSA (g)', () => {
  const f = carregar({});
  const cond = f.invReanaliseStatus(naboRean(87, 85, 99.5));
  assert.equal(cond.status, 'Condicional');                    // germinação 87: faixa 80–89,9
  assert.doesNotMatch(cond.motivo, /padrão não cadastrado|sem padrão/);
  assert.match(cond.motivo, /massa de referência/);
  assert.equal(f.invReanaliseStatus(naboRean(96, 87, 99.9)).status, 'Aprovado');
});

test('IPR Suprema aveia branca S1: aptidão forrageira conclui, OC não analisada não trava', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(96, 96, 99.9));
  assert.equal(s.status, 'Aprovado');
  assert.doesNotMatch(s.motivo, /aptidão/);
  assert.match(s.motivo, /OC não analisada/);                  // nota, não revisão
  assert.equal(f.invReanaliseStatus(supremaRean(94, 95, 100)).status, 'Aprovado');
});

test('divergência real OUTRAS ESPÉCIES × OBSERVAÇÃO segue em revisão, só nesse lote', () => {
  const f = carregar({});
  const div = f.invReanaliseStatus(supremaRean(97, 96, 99.9, {
    lote: '26AB318', observacao: '2 trigo + 1 azevém',
    analises: { 'OFICIAL VIGOR': 96, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 2 },
  }));
  assert.equal(div.status, 'Revisão técnica');
  assert.match(div.motivo, /divergência|conferir/i);
});

// Regressão 27/12/2026 (2ª rodada): após o PR #102 restaram 6 revisões.
// Nabo: OBSERVAÇÃO com percentual decimal ("0,27%") era cortada na vírgula
// e somava 27/20 sementes. IPR Suprema 320/321: Vicia fora do dicionário
// da aveia branca. 322: DOSN 1 sem composição segue revisão (pode ser
// nociva proibida, máximo 0) com motivo acionável.
test('nabo: percentual decimal na OBSERVAÇÃO não vira contagem de sementes', () => {
  const f = carregar({});
  const cond = f.invReanaliseStatus({ ...naboRean(87, 85, 99.5),
    observacao: '0,27% de outras sementes' });
  assert.equal(cond.status, 'Condicional');
  assert.doesNotMatch(cond.motivo, /divergência|conferir OUTRAS/i);
  const aprov = f.invReanaliseStatus({ ...naboRean(96, 87, 99.9), lote: '36N337',
    observacao: '2 trigo; 0,18% de material inerte',
    analises: { 'OFICIAL VIGOR': 87, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 2 } });
  assert.equal(aprov.status, 'Aprovado');
  assert.doesNotMatch(aprov.motivo, /divergência|conferir OUTRAS/i);
});

test('IPR Suprema 320/321: Vicia sativa/villosa é outra espécie cultivada', () => {
  const f = carregar({});
  for (const [lote, obs] of [['26AB320', '1 Vicia sativa'], ['26AB321', '1 Vicia villosa']]) {
    const s = f.invReanaliseStatus(supremaRean(98, 95, 99.9, {
      lote, observacao: obs,
      analises: { 'OFICIAL VIGOR': 95, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 1 },
    }));
    assert.equal(s.status, 'Aprovado', lote + ': ' + s.motivo);
    assert.doesNotMatch(s.motivo, /não identificada|identificar espécies/i);
  }
});

test('OC 1 com SN 0 e OBSERVAÇÃO vazia conclui sem espécie (não é nociva)', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 97, 99.9, {
    lote: '26AB322',
    analises: { 'OFICIAL VIGOR': 97, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 1, 'SEMENTES NOCIVAS': 0 },
  }));
  // SN = 0 lançado exclui nociva; 1 está dentro do máximo de qualquer classe
  // não nociva da S1 (cultivada 2, silvestre 2, aveia preta 5)
  assert.equal(s.status, 'Aprovado', s.motivo);
  assert.doesNotMatch(s.motivo, /nociva proibida|identificar/i);
});

// Decisão da Qualidade em 28/12/2026: "nenhuma" com semente contada é dado contraditório.
test('26AB322 real: OC 1 com OBSERVAÇÃO "nenhuma" → Revisão técnica (divergência)', () => {
  const f = carregar({});
  const an = (oc, sn) => ({ 'OFICIAL VIGOR': 97, 'PUREZA': 99.9, 'OUTRAS ESPECIES': oc, 'SEMENTES NOCIVAS': sn });
  const st = (observacao, analises) => f.invReanaliseStatus(supremaRean(95, 97, 99.9, { lote: '26AB322', observacao, analises }));
  for (const obs of ['nenhuma', 'Nenhuma.', 'NENHUMA SEMENTE', 'sem outras espécies']) {
    const s = st(obs, an(1, 0));
    assert.equal(s.status, 'Revisão técnica', obs);
    assert.match(s.motivo, /conferir OUTRAS ESPÉCIES .*\(1\) com a OBSERVAÇÃO/);
    assert.ok(s.pendencias.length, 'frase curta da tabela');
  }
  assert.equal(st('nenhuma', an(0, 1)).status, 'Revisão técnica');
  // sem contradição: DOSN zero (26AB310, 26AB319), fala só das nocivas, ou anotação geral
  assert.equal(st('nenhuma', an(0, 0)).status, 'Aprovado');
  assert.equal(st('nenhuma nociva', an(1, 0)).status, 'Aprovado');
  assert.equal(st('443kg', an(1, 0)).status, 'Aprovado');
});

test('sem observação e sem coluna SN: DOSN 1 segue revisão (pode ser proibida)', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 97, 99.9, {
    lote: '26AB322',
    analises: { 'OFICIAL VIGOR': 97, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 1 },
  }));
  assert.equal(s.status, 'Revisão técnica');
  assert.match(s.motivo, /nociva proibida/);
});

test('sem observação com SN > 0: segue revisão (nociva pode ser proibida)', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 97, 99.9, {
    analises: { 'OFICIAL VIGOR': 97, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 0, 'SEMENTES NOCIVAS': 1 },
  }));
  assert.equal(s.status, 'Revisão técnica');
});

test('OC acima do menor máximo não nocivo, sem observação: revisão de classe', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 97, 99.9, {
    analises: { 'OFICIAL VIGOR': 97, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 3, 'SEMENTES NOCIVAS': 0 },
  }));
  assert.equal(s.status, 'Revisão técnica');   // 3 > cultivada/silvestre (2), cabe só em aveia preta (5)
  assert.doesNotMatch(s.motivo, /nociva proibida/);
});

// Regressão 27/12/2026 (3ª rodada): a soma da OBSERVAÇÃO confere com
// OC + SN (OUTRAS ESPÉCIES + SEMENTES NOCIVAS), como a Laíse esclareceu.
// O sistema comparava só com OUTRAS ESPÉCIES e jogava o nabo em revisão.
test('nabo real: OBSERVAÇÃO soma OC + SN (26N336 Condicional, 36N337 Aprovado)', () => {
  const f = carregar({});
  const cond = f.invReanaliseStatus({ ...naboRean(87, 85, 99.5), lote: '26N336',
    observacao: '15 Fallopia convolvulus; 10 Raphanus raphanistrum; 2 Galium aparine',
    analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99.5, 'OUTRAS ESPECIES': 0, 'SEMENTES NOCIVAS': 27 } });
  assert.equal(cond.status, 'Condicional', cond.motivo);   // germ 87; 27 nocivas toleradas ≤ 30 (S2)
  assert.doesNotMatch(cond.motivo, /divergência|conferir/i);
  const aprov = f.invReanaliseStatus({ ...naboRean(96, 87, 99.9), lote: '36N337',
    observacao: '16 Fallopia convolvulus; 2 Galium aparine; 2 Avena strigosa',
    analises: { 'OFICIAL VIGOR': 87, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 2, 'SEMENTES NOCIVAS': 18 } });
  assert.equal(aprov.status, 'Aprovado', aprov.motivo);
  assert.doesNotMatch(aprov.motivo, /divergência|conferir/i);
});

test('26AB318 real: Bromus silvestre fora de OC + SN, confere por classe e aprova', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 96, 99.9, {
    lote: '26AB318',
    observacao: '1 Bromus sp.; 1 Raphanus sativus var. oleiferus; 1 Vicia villosa',
    analises: { 'OFICIAL VIGOR': 96, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 2, 'SEMENTES NOCIVAS': 0 },
  }));
  // OC = 2 cultivadas (Raphanus oleiferus + Vicia villosa), SN = 0 nocivas;
  // Bromus sp. é a silvestre (sem coluna própria), 1 ≤ máximo 2 da S1
  assert.equal(s.status, 'Aprovado', s.motivo);
  assert.doesNotMatch(s.motivo, /divergência|conferir/i);
});

test('silvestre certa na observação também fica fora de OC + SN', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 96, 99.9, {
    observacao: '1 semente silvestre; 1 trigo',
    analises: { 'OFICIAL VIGOR': 96, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 1, 'SEMENTES NOCIVAS': 0 },
  }));
  assert.equal(s.status, 'Aprovado', s.motivo);
});

test('espécie fora do dicionário não é atribuída a silvestre por eliminação', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 96, 99.9, {
    observacao: '1 Xyzabc desconhecida; 1 trigo',
    analises: { 'OFICIAL VIGOR': 96, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 1, 'SEMENTES NOCIVAS': 0 },
  }));
  assert.equal(s.status, 'Revisão técnica', s.motivo);
});

test('divergência por classe de verdade segue revisão (nociva fora do SN)', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(95, 96, 99.9, {
    observacao: '1 Fallopia convolvulus; 1 trigo',
    analises: { 'OFICIAL VIGOR': 96, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 1, 'SEMENTES NOCIVAS': 0 },
  }));
  assert.equal(s.status, 'Revisão técnica', s.motivo);   // nociva tolerada na observação, SN = 0
});

test('formato antigo sem coluna SN: OUTRAS ESPÉCIES já é o total, sem dupla soma', () => {
  const f = carregar({});
  const s = f.invReanaliseStatus(supremaRean(96, 96, 99.9, {
    lote: '27AB01', observacao: '1 Fallopia convolvulus; 1 trigo',
    analises: { 'OFICIAL VIGOR': 96, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 2 },
  }));
  assert.equal(s.status, 'Aprovado', s.motivo);
});

test('status compacto: só o selo clicável, motivo fora da linha', () => {
  const f = carregar({ REANALISES_INVERNO: ABA25 });
  const x = f.invReanaliseLinhas()[0];
  const btn = f.invReanaliseStatusHtml(x, 0);
  assert.match(btn, /<button type="button" class="inv-rean-st-btn" aria-expanded="false"/);
  assert.match(btn, /aria-controls="inverno-rean-det-0"/);
  assert.match(btn, /onclick="invToggleReanalise\(this\)"/);
  assert.match(btn, /<span class="inv-selo [^"]*">Aprovado<\/span>/);
  assert.match(btn, /inv-rean-seta/);
  assert.doesNotMatch(btn, /Germinação:|Pureza:|DOSN|reanalisado/);   // motivo/observação não ocupam a linha
});

test('observações completas só no detalhe escondido, acessível ao clicar', () => {
  const f = carregar({ REANALISES_INVERNO: ABA25 });
  const x = f.invReanaliseLinhas()[0];
  const det = f.invReanaliseDetalheHtml(x);
  assert.match(det, /inv-rean-obs/);
  assert.match(det, /Observação:<\/span> reanalisado/);
  assert.ok(det.length > 40 && /Germinação|Pureza|DOSN/.test(det), det);   // motivo completo continua acessível
  // render: linha principal sem motivo/observação + linha de detalhe hidden
  assert.match(html, /<tr class="inv-det-row" id="inverno-rean-det-\$\{i\}" hidden>/);
  assert.match(html, /invReanaliseStatusHtml\(x, i\)/);
  assert.doesNotMatch(html.slice(html.indexOf('function renderInvernoReanalises'), html.indexOf('// Status compacto')), /x\.status\.motivo|l\.observacao/);
});

test('clicar no status expande e clicar de novo recolhe', () => {
  const f = carregar({});
  const det = { hidden: true, classList: { contains: c => c === 'inv-det-row' } };
  const attrs = {};
  const btn = { closest: () => ({ nextElementSibling: det }), setAttribute: (k, v) => { attrs[k] = v; } };
  f.invToggleReanalise(btn);
  assert.equal(det.hidden, false);
  assert.equal(attrs['aria-expanded'], 'true');
  f.invToggleReanalise(btn);
  assert.equal(det.hidden, true);
  assert.equal(attrs['aria-expanded'], 'false');
});


// ---- seleção de lotes + PDF (mesmo padrão dos Lotes Detalhados) ----
function funcaoPdf(nome) {
  const ini = html.indexOf('function ' + nome + '(');
  assert.ok(ini >= 0, nome);
  let i = html.indexOf('{', ini), n = 0;
  for (; i < html.length; i++) { if (html[i] === '{') n++; else if (html[i] === '}' && --n === 0) break; }
  return html.slice(ini, i + 1);
}
function carregarPdf(dados) {
  const ini = html.indexOf('// Resultados laboratoriais do Inverno na mesma linha');
  const fim = html.indexOf('// -------- LOTES DETALHADOS --------');
  const ini2 = html.indexOf('// -------- REANÁLISES (Inverno) --------');
  const fim2 = html.indexOf('// -------- CULTIVARES --------');
  const els = {};
  const mkEl = () => ({ innerHTML: '', disabled: false, addEventListener() {} });
  const ctx = Object.assign({
    LOCAL_RASTREL_INVERNO: { lotes: {} },
    invBenefEsc: v => v == null ? '' : String(v),
    invUbsDe: r => r.ubs || '__sem_ubs__',
    invUbsRotulo: v => v === '__sem_ubs__' ? 'Sem UBS informada' : v,
    invFmtKg: kg => kg == null ? '—' : kg + ' kg',
    invFmtT: kg => (kg / 1000) + ' t',
    document: {
      getElementById: id => (els[id] = els[id] || mkEl()),
      querySelectorAll: () => [],
    },
    confirm: () => true,
    capturado: null,
  }, dados);
  vm.createContext(ctx);
  const nomes = ['ldEsc', 'ldNum', 'ldPct', 'ldVal', 'ldKv', 'ldCriarSelecao', 'ldReanStatusLista', 'ldResumoReanalises', 'ldPaginaReanalise'];
  vm.runInContext(
    html.slice(ini, fim) + '\n' + html.slice(ini2, fim2) + '\n' + nomes.map(funcaoPdf).join('\n') +
    '\nfunction ldImprimir(titulo, lotes, resumo, pagina, origem) { capturado = { titulo, lotes, resumo, pagina, origem }; }' +
    '\nthis.f = { invReanaliseLinhas, ldCriarSelecao, ldResumoReanalises, ldPaginaReanalise };',
    ctx);
  return { f: ctx.f, ctx, els };
}
function selecaoRean(f, ctx, lista) {
  return f.ldCriarSelecao({
    tbody: 'inverno-rean-tbody',
    ids: { txt: 'ldr-sel-txt', exibidos: 'ldr-sel-exibidos', limpar: 'ldr-sel-limpar', imprimir: 'ldr-sel-imprimir' },
    chave: x => x.chave,
    lista: () => lista,
    todos: () => f.invReanaliseLinhas(),
    titulo: 'SEEDMAX — Reanálises de Inverno', origem: 'Reanálises · Inverno',
    resumo: f.ldResumoReanalises, pagina: f.ldPaginaReanalise,
  });
}

test('barra de seleção e caixinha na aba, igual aos Lotes Detalhados', () => {
  const aba = html.slice(html.indexOf('id="page-inverno-reanalises"'), html.indexOf('<!-- INVERNO: CULTIVARES -->'));
  assert.match(aba, /id="ldr-sel-txt"[^>]*>Nenhum lote selecionado</);
  assert.match(aba, /onclick="ldSelReanalises\.exibidos\(\)">Selecionar exibidos</);
  assert.match(aba, /onclick="ldSelReanalises\.limpar\(\)" disabled>Limpar seleção</);
  assert.match(aba, /onclick="ldSelReanalises\.imprimir\(\)" disabled>🖨️ Imprimir \/ Salvar PDF</);
  assert.match(aba, /<th class="ld-selcol" title="Selecionar lotes para impressão">✓<\/th>/);
  assert.match(html, /const ldSelReanalises = ldCriarSelecao\(/);
  assert.match(html, /titulo: 'SEEDMAX — Reanálises de Inverno'/);
});

test('seleção: exibidos respeita o filtro; sem seleção não imprime e botão fica desabilitado', () => {
  const { f, ctx, els } = carregarPdf({ REANALISES_INVERNO: ABA25 });
  const linhas = f.invReanaliseLinhas();
  const filtradas = linhas.filter(x => x.l.cultura !== 'Cevada');   // filtro aplicado na tela
  const sel = selecaoRean(f, ctx, filtradas);
  sel.barra();
  assert.equal(els['ldr-sel-imprimir'].disabled, true);
  sel.imprimir();
  assert.equal(ctx.capturado, null);                              // sem seleção: nada (padrão existente)
  sel.exibidos();
  assert.equal(sel.sel.size, 2);                                  // só os exibidos, PGW fora
  assert.match(els['ldr-sel-txt'].innerHTML, /<b>2<\/b> lotes selecionados/);
  assert.equal(els['ldr-sel-imprimir'].disabled, false);
  assert.match(sel.celula(filtradas[0]), /type="checkbox"[^>]* checked/);
  assert.doesNotMatch(sel.celula(linhas[2]), / checked/);
  sel.limpar();
  assert.equal(sel.sel.size, 0);
});

test('PDF dos selecionados: título e conteúdo da reanálise, sem origem', () => {
  const { f, ctx } = carregarPdf({ REANALISES_INVERNO: ABA25 });
  const linhas = f.invReanaliseLinhas();
  const sel = selecaoRean(f, ctx, linhas);
  sel.alternar(linhas[2].chave, true);
  sel.alternar(linhas[0].chave, true);
  sel.imprimir();
  assert.equal(ctx.capturado.titulo, 'SEEDMAX — Reanálises de Inverno');
  assert.equal(ctx.capturado.origem, 'Reanálises · Inverno');
  assert.deepEqual([...ctx.capturado.lotes.map(x => x.l.lote)], ['27AB10', 'PGW01']);
  const resumo = ctx.capturado.resumo(ctx.capturado.lotes);
  for (const t of ['27AB10', 'IPR ESMERALDA', 'Aveia Branca', 'S1', '91%', '83%', '98,6%', 'Aprovado', '14.000', 'PGW01'])
    assert.ok(resumo.includes(t), t);
  assert.doesNotMatch(resumo, /Origem|Produção própria|Prestação/);
  const pag = ctx.capturado.pagina(ctx.capturado.lotes[0], 1, 2);
  for (const t of ['Lote · Reanálise', '27AB10', 'Resultados da Reanálise', 'Germinação', '91%', 'Vigor', '83%',
                   'Pureza', '98,6%', 'Status da reanálise', 'Aprovado', 'Motivo do status', 'Observação', 'reanalisado',
                   '14.000 kg', '1 de 2'])
    assert.ok(pag.includes(t), t);
  assert.doesNotMatch(pag, /Origem|Produção própria|Prestação/);
  assert.doesNotMatch(resumo + pag, /20\/12\/2026|>Data</);
});

test('data não é exibida na aba nem no PDF (não é preenchida na planilha)', () => {
  const aba = html.slice(html.indexOf('id="page-inverno-reanalises"'), html.indexOf('<!-- INVERNO: CULTIVARES -->'));
  assert.doesNotMatch(aba, />Data</);
  const render = html.slice(html.indexOf('function renderInvernoReanalises()'), html.indexOf('// Status compacto da reanálise'));
  assert.doesNotMatch(render, /r\.data/);
  assert.match(render, /colspan="9"/);
  const pdf = html.slice(html.indexOf('function ldResumoReanalises'), html.indexOf('const ldSelReanalises'));
  assert.doesNotMatch(pdf, /<th>Data<\/th>|ldKv\('Data'|r\.data/);
  // dado preservado por dentro: registro continua lendo a data, só não exibe
  const f = carregar({ REANALISES_INVERNO: ABA25 });
  assert.equal(f.invReanaliseLinhas()[0].rean.data.valor, '20/12/2026');
  assert.ok(f.invReanaliseLinhas()[0].rean.outros.every(o => !/DATA/i.test(o.campo)));
});
