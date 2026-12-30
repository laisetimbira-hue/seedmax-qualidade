// RASTREL › Mapa físico: uma pilha (fila de um bloco) só recebe lotes de uma peneira (sem navegador).
// Rodar: node --test tests/rastrel-peneira-pilha.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length, fim = html.indexOf('"', ini);
const mapa = html.slice(ini, fim).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const pagina = html.slice(0, ini) + html.slice(fim);
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const trecho = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return t.slice(i, j); };
const MARCA = ['/* RASTREL_PENEIRA_PILHA_V1 —', '/* /RASTREL_PENEIRA_PILHA_V1 */'];
const plain = o => JSON.parse(JSON.stringify(o));
const R = (() => { const c = {}; vm.createContext(c);
  vm.runInContext(trecho(app, ...MARCA) + '\nthis.r={PN_DIFERENTE,normPeneira,itensDaPilha,situacaoPilha,motivoNovaPeneira,motivoCadastroPilha,motivoMoverPara,motivoRetornoPilha,motivoEdicaoPilha,peneirasDoLote};', c); return c.r; })();

const p = (lote, peneira, x = {}) => ({ lote, lotes: lote ? [lote] : [], cultivar: 'TITANIUM', categoria: 'S1', peneira, qtd: '9BB', file: 0, ...x });
const F = (pilhas, x = {}) => ({ armazens: { 'Armazém 3': [{ id: 'A3B1', pilhas }] }, decl: {}, bags: [], sacaria: [], ...x });
const itens = (f, fila = 0) => R.itensDaPilha(f, 'Armazém 3', 'A3B1', fila);

test('a regra é a mesma no mapa e na página do RASTREL', () => {
  assert.equal(trecho(app, ...MARCA), trecho(pagina, ...MARCA));
});

test('texto da peneira: variações de escrita são a mesma peneira; vazio é não informada', () => {
  for (const [v, e] of [['p2', 'P2'], [' P 2 ', 'P2'], ['Peneira 1', 'P1'], ['s/p', 'S/P'], ['SP', 'S/P'], ['SEM', 'S/P'], ['sem peneira', 'S/P'], ['', ''], [null, ''], ['-', ''], ['—', ''], ['5,5', '5,5'], ['Redonda 5,5', 'REDONDA 5,5']])
    assert.equal(R.normPeneira(v), e, String(v));
});

test('regras 1, 2, 3 e 5: pilha uniforme, diferente e vazia', () => {
  const f = F([p('A1', 'P2'), p('A2', 'p2'), p('B1', 'P1', { file: 1 })]);
  assert.equal(R.situacaoPilha(itens(f)).peneira, 'P2');
  assert.equal(R.situacaoPilha(itens(f, 1)).peneira, 'P1');                 // cada fila é uma pilha
  assert.equal(R.motivoNovaPeneira(itens(f), 'P2'), '');
  assert.equal(R.motivoNovaPeneira(itens(f), 'P1'), 'Peneira diferente da pilha. Selecione outra pilha.');
  assert.match(R.motivoNovaPeneira(itens(f), ''), /Informe a peneira/);
  assert.equal(R.situacaoPilha([]).estado, 'vazia');
  assert.equal(R.motivoNovaPeneira([], 'P1'), '');
});

test('regra 6: divergente ou não informada exige conferência, mesmo com peneira igual à de um lote', () => {
  for (const [f, t] of [[F([p('A1', 'P2'), p('A2', 'P1')]), /divergentes.*P1: A2 · P2: A1/], [F([p('A1', 'P2'), p('A2', '')]), /não informada.*sem peneira: A2/], [F([p('A1', '')]), /não informada/]]) {
    assert.equal(R.situacaoPilha(itens(f)).estado, 'conferir');
    assert.match(R.motivoNovaPeneira(itens(f), 'P2'), t);
    assert.match(R.motivoNovaPeneira(itens(f), 'P2'), /Confira as peneiras/);
  }
});

test('regra 4: digitar a peneira da pilha não contorna quando o lote já tem outra cadastrada', () => {
  const f = F([p('A1', 'P2')], { bags: [{ lote: 'N1', peneira: 'P1', status: 'em_estoque', localizacao_atual: '' }] });
  const m = R.motivoCadastroPilha(f, 'Armazém 3', 'A3B1', 0, 'N1', 'P2');
  assert.match(m, /^Peneira diferente da pilha\. Selecione outra pilha\./); assert.match(m, /já está cadastrado com peneira P1/);
  assert.equal(R.motivoCadastroPilha(f, 'Armazém 3', 'A3B1', 0, 'NOVO', 'P2'), '');
});

test('bags NFC e sacaria contam na pilha onde aparecem; expedidos e de outra fila não', () => {
  const bag = (lote, peneira, x = {}) => ({ id: lote, lote, peneira, epc: 'E' + lote, status: 'em_estoque', localizacao_atual: 'A3B1', ...x });
  const f = F([p('A1', 'P2'), p('Z', 'P2', { file: 1 })], {
    bags: [bag('N1', 'P1'), bag('N2', 'P1', { fila_mapa: { bloco: 'A3B1', fila: 2 } }), bag('N3', 'P1', { status: 'expedido' })],
    sacaria: [{ id: 's', status: 'em_estoque', armazem: 'Armazém 3', bloco: 'A3B1', fila: 2, lote: 'S1', peneira: 'P2' }, { id: 't', status: 'esgotado', armazem: 'Armazém 3', bloco: 'A3B1', fila: 1, lote: 'S2', peneira: 'P9' }],
  });
  assert.deepEqual(plain(itens(f).map(i => [i.origem, i.lote])), [['mapa', 'A1'], ['nfc', 'N1']]);
  assert.deepEqual(plain(itens(f, 1).map(i => [i.origem, i.lote])), [['mapa', 'Z'], ['nfc', 'N2'], ['sacaria', 'S1']]);
});

test('movimentação: pilha vazia aceita; ocupada segue a regra; lote sem peneira não entra em pilha ocupada', () => {
  const ok = itens(F([p('A1', 'P2')]));
  assert.equal(R.motivoMoverPara([], 'X', ['']), '');
  assert.equal(R.motivoMoverPara(ok, 'X', ['P2', 'p2']), '');
  assert.equal(R.motivoMoverPara(ok, 'X', ['P1']), R.PN_DIFERENTE);
  assert.match(R.motivoMoverPara(ok, 'X', ['P2', '']), /sem peneira informada/);
  assert.match(R.motivoMoverPara([], 'X', ['P1', 'P2']), /peneiras diferentes/);
});

test('estorno: volta para pilha igual ou já inconsistente; não mistura pilha uniforme', () => {
  assert.equal(R.motivoRetornoPilha(itens(F([p('A1', 'P2')])), 'X', 'P2'), '');
  assert.equal(R.motivoRetornoPilha(itens(F([p('A1', 'P2'), p('A2', 'P1')])), 'X', 'P1'), '');
  assert.match(R.motivoRetornoPilha(itens(F([p('A1', 'P2')])), 'X', 'P1'), /^Peneira diferente da pilha/);
});

test('edição: não pode desfazer pilha uniforme; corrigir pilha inconsistente é livre', () => {
  const A = itens(F([p('A1', 'P2'), p('A2', 'P2')])), B = itens(F([p('A1', 'P2'), p('A2', 'P1')]));
  assert.match(R.motivoEdicaoPilha(A, B, 'B1'), /Mova o lote/);
  assert.equal(R.motivoEdicaoPilha(B, A, 'B1'), '');
  assert.equal(R.motivoEdicaoPilha(B, B, 'B1'), '');
  assert.equal(R.motivoEdicaoPilha(itens(F([p('A1', 'P2')])), itens(F([p('A1', 'P1')])), 'B1'), '');
});

/* Compara a regra com o desenho real do mapa (montarPlanilha), fila por fila. */
export function compararComDesenho(fisico, decl, bags) {
  const ctx = { STATE: { fisico, filasDecl: decl, bags, sacaria: [], data: {}, extras: {} }, ORDEM: ['Armazém 2', 'Armazém 3', 'Armazém 4', 'Garagem'] };
  vm.createContext(ctx);
  vm.runInContext(trecho(app, '/* RASTREL_FILAS_V1 —', '/* RASTREL_MAPA_ORIENTACAO_V1') + trecho(app, 'const SAFRAS_MAPA=', 'function safraP(') +
    trecho(app, 'function normLote(', 'function montarTag(') + trecho(app, '/* RASTREL_SACARIA_MAPA_V1', '/* /RASTREL_SACARIA_MAPA_V1 */') + '\nmontarPlanilha();', ctx);
  let n = 0;
  for (const [wh, blocos] of Object.entries(ctx.STATE.data)) for (const b of blocos) for (let fila = 0; fila < b.filas; fila++) {
    const tela = b.pilhas.filter(x => (x.file || 0) === fila).map(x => [x.lote || '', R.normPeneira(x.peneira)].join('|')).sort();
    const regra = R.itensDaPilha({ armazens: fisico.armazens, decl, bags, sacaria: [] }, wh, b.id, fila).map(x => [x.lote, x.peneira].join('|')).sort();
    assert.deepEqual(plain(regra), plain(tela), wh + ' ' + b.id + ' fila ' + (fila + 1)); n++;
  }
  return n;
}
test('a regra enxerga exatamente os lotes que o mapa desenha em cada fila', () => {
  const bag = (lote, loc, st = 'em_estoque', x = {}) => ({ id: lote + loc, lote, peneira: 'P1', epc: 'E', status: st, localizacao_atual: loc, cultivar_nome: 'C', ...x });
  const fisico = { armazens: { 'Armazém 2': [], 'Armazém 3': [{ id: 'A3B1', nfiles: 2, pilhas: [p('EXP', 'P2'), p('FORA', ''), p('MOV', 'P2', { file: 1 }), p('M1/M2', '', { lotes: ['M1', 'MOV'] }), p('', 'P2'), p('LIVRE', 'P2', { file: 1 })] }, { id: 'A3B2', pilhas: [] }], 'Armazém 4': [], Garagem: [] } };
  const bags = [bag('EXP', 'A3B1', 'expedido'), bag('FORA', ''), bag('MOV', 'A3B2'), bag('N', 'A3B1', 'em_estoque', { fila_mapa: { bloco: 'A3B1', fila: 2 } }), bag('SEMTAG', 'A3B2', 'aguardando_tag', { epc: null })];
  assert.equal(compararComDesenho(fisico, { 'Armazém 3': { A3B2: 3 } }, bags), 5);
});

test('todos os caminhos que põem lote em pilha passam pela regra; o cadastro confere de novo na transação', () => {
  const cad = trecho(app, 'async function adicionarLoteFisico(', 'async function adicionarFilaFisica(');
  const tx = cad.slice(cad.indexOf('runTransaction'));
  assert.match(tx.slice(0, tx.indexOf('bloco.pilhas.push(np)')), /motivoCadastroPilha\(fontesPilha\(atual,decl\)/);
  assert.match(trecho(app, 'async function executarMovimentoLote(', 'function moverLoteFisico('), /motivoMoverLotePilha\(fontes/);
  assert.match(trecho(app, 'async function estornarSaida(', 'async function cancelarCadastroFisico('), /motivoRetornoPilha/);
  for (const [f, ate] of [['async function criarLote(', 'async function carregarLotes('], ['async function confirmarCadastroSacaria(', 'async function abrirSaidaSacaria('], ['async function confirmarCadastroPalete(', 'async function retirarDePaleteNfc(']])
    assert.match(trecho(pagina, f, ate), /motivoCadastroPilha\(/, f);
  assert.match(trecho(pagina, 'async function confirmarMoverSacaria(', 'const SAC_TIPOS'), /motivoMoverPara\(/);
  assert.match(trecho(pagina, 'async function salvarEdicaoLote(', 'async function carregarExpedicoesDo('), /motivoEdicaoPeneiraLote\(/);
  assert.match(trecho(pagina, 'async function confirmarEstornoNfc(', '</script>'), /motivoRetornoPilha\(/);
  for (const f of ['confirmarMovimentacao', 'alocarLoteNoPosicao', 'alocarBagNoSlot']) assert.match(trecho(pagina, 'async function ' + f + '(', '\n}\n'), /motivoBagsParaPosicao\(/, f);
});

test('detalhes da pilha mostram a peneira (ou que falta) e o aviso de conferência', () => {
  const card = trecho(app, 'function pilhaCard(', 'function showForm(');
  assert.match(card, /Peneira '\+esc\(p\.peneira\)/); assert.match(card, /Peneira não informada/);
  assert.match(trecho(app, 'function renderDrawer(', '/* Cadastro manual no RASTREL'), /avisosPeneira\(\)\.forEach/);
});

test('bags e sacaria só contam como carregados quando o servidor confirma (cache vazio não vale)', () => {
  const ctx = { STATE: { bagsOk: false, sacariaOk: true } }; vm.createContext(ctx);
  vm.runInContext(trecho(app, 'function exigirBagsLidos(', '/* Peneiras das pilhas manuais') + '\nthis.f={ouvirConfirmado,exigirBagsLidos};', ctx);
  let emitir, falhar, desenhos = 0, erros = 0;
  ctx.f.ouvirConfirmado({ onSnapshot: (o, a, b) => { assert.equal(o.includeMetadataChanges, true); emitir = a; falhar = b; } }, 'bagsOk', () => desenhos++, () => erros++);
  const snap = (fromCache, mudou) => ({ metadata: { fromCache }, docChanges: () => Array(mudou).fill({}) });
  emitir(snap(true, 0));
  assert.throws(ctx.f.exigirBagsLidos, /bags ainda não foram confirmados/); assert.equal(desenhos, 1);
  emitir(snap(false, 0));                                       // servidor confirma o mesmo conteúdo: libera sem redesenhar
  assert.doesNotThrow(ctx.f.exigirBagsLidos); assert.equal(desenhos, 1);
  emitir(snap(false, 3)); assert.equal(desenhos, 2);
  emitir(snap(true, 0)); assert.throws(ctx.f.exigirBagsLidos);   // caiu a conexão
  emitir(snap(false, 0)); falhar(new Error('x')); assert.throws(ctx.f.exigirBagsLidos); assert.equal(erros, 1);
  ctx.STATE.bagsOk = true; ctx.STATE.sacariaOk = false; assert.throws(ctx.f.exigirBagsLidos, /sacaria/);
});

test('cadastro, mover, conferir e estornar esperam a confirmação do servidor', () => {
  for (const [a, b] of [['async function adicionarLoteFisico(', 'async function adicionarFilaFisica('], ['async function executarMovimentoLote(', 'function moverLoteFisico('], ['async function conferirPeneiraPilha(', '/* /RASTREL_CORRECAO_V1 */'], ['async function estornarSaida(', 'async function cancelarCadastroFisico(']])
    assert.match(trecho(app, a, b), /exigirBagsLidos\(\)/, a);
  assert.doesNotMatch(app, /bagsOk=true/);
});
