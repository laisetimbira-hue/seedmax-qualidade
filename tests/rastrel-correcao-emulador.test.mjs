// RASTREL › Mapa físico: correção de lote/quantidade, estorno, refazer e cancelamento de cadastro,
// com o código real da tela contra o emulador do Firestore e as regras do RASTREL. Nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-correcao-emulador.test.mjs"
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length, fim = html.indexOf('"', ini);
const mapa = html.slice(ini, fim).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const trecho = (a, b) => { const i = app.indexOf(a), j = app.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return app.slice(i, j); };
const CODIGO = [
  "const ORDEM = ['Armazém 2','Armazém 3','Armazém 4','Garagem'];",
  trecho('function normLote(', 'function clonar('),
  trecho('function numFromQtd(', 'function allBags('),
  trecho('/* RASTREL_FILAS_V1 —', '/* /RASTREL_FILAS_V1 */'),
  trecho('/* RASTREL_PENEIRA_PILHA_V1 —', '/* RASTREL_MAPA_ORIENTACAO_V1'),
  trecho('function dadosFirestore(', 'async function adicionarLoteFisico('),
  trecho('/* RASTREL_MOV_V2 —', '/* /RASTREL_MOV_V2 */'),
  trecho('function localizarPilhaFisica(', 'function moverLoteFisico('),
].join('\n');

let env;
const pilha = (lote, qtd, x = {}) => ({ lote, lotes: [lote], cultivar: 'TITANIUM', categoria: 'S1', peneira: 'P2', qtd, file: 0, raw: 'TITANIUM ' + lote + ' ' + qtd, ...x });
const FISICO = () => ({
  origem: 'MAPEAMENTO.xlsx', armazens: {
    'Armazém 2': [{ id: 'A2-1', fileira: 0, order: 0, pilhas: [pilha('25AB188', '12SC', { sc: 12, bb: 0 })] }],
    'Armazém 3': [
      { id: 'A3B11', fileira: 0, order: 0, pilhas: [pilha('26S001', '20BB', { bb: 20 }), pilha('26S002', '9BB')] },
      { id: 'A3B12', fileira: 0, order: 1, pilhas: [pilha('26S003', '5BB', { cadastrado_no_rastrel: true, cadastrado_em: '2026-12-01T10:00:00.000Z' })] },
      { id: 'A3B13', fileira: 0, order: 2, pilhas: [pilha('26S004', '7BB', { cadastrado_no_rastrel: true, cadastrado_em: '2026-12-01T10:00:00.000Z' })] },
    ],
    'Armazém 4': [{ id: 'A4B5', fileira: 1, order: 0, pilhas: [] }], 'Garagem': [],
  },
});
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rastrel', firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/vis').set({ name: 'Vis', email: 'v@x', role: 'VISUALIZADOR', active: true });
    await db.doc('mapa/fisico').set(FISICO());
    await db.doc('mapa/filas').set({ blocos: {} });
    await db.doc('mapa/estado').set({ movs: [{ id: 'antiga', ts: 1, destino: 'Expedição', lote: '26S001', qtd: 3, armazem: 'Armazém 3', bloco: 'A3B11' }], notas: {}, a2: [], updatedAt: 1 });
    await db.doc('bags/n1').set({ lote: '26S777', epc: 'E777', status: 'em_estoque', localizacao_atual: 'A3B13' });
  });
});
after(async () => { await env.cleanup(); });

function tela(uid = 'op', perfil = 'OPERADOR') {
  const db = env.authenticatedContext(uid).firestore();
  const parent = { rastrelDb: db, JSON, rastrelPerfil: perfil, rastrelUsuarioAtual: () => ({ nome: 'Maria Op', email: 'maria@x', uid }) };
  const ctx = { STATE: { preview: false, cloud: true, db, fisico: {}, bags: [{ lote: '26S777', epc: 'E777', status: 'em_estoque' }], movs: [] },
    window: { parent }, localStorage: { getItem: () => null }, toast() {}, Date, Promise, JSON, Math, Number, String, Object, Array, Error, console, firebase };
  vm.createContext(ctx);
  vm.runInContext(CODIGO + '\nthis.__f={registrarMovFisico,corrigirPilhaFisica,estornarSaida,cancelarCadastroFisico,validarCorrecao,motivoNaoEstorna,totaisMovs,estornosPorId,motivoNaoCancela};', ctx);
  return ctx.__f;
}
const ler = async () => { let r; await env.withSecurityRulesDisabled(async c => { const db = c.firestore();
  r = { fisico: (await db.doc('mapa/fisico').get()).data(), movs: (await db.doc('mapa/estado').get()).data().movs }; }); return r; };
const achar = (f, wh, bloco, lote) => f.armazens[wh].find(b => b.id === bloco).pilhas.find(p => p.lote === lote);
const sel = (wh, bloco, p) => ({ wh, block: { id: bloco }, p });

test('saída em sacas continua em sacas (antes virava BB) e guarda o retrato da pilha', async () => {
  const f = tela();
  await f.registrarMovFisico(sel('Armazém 2', 'A2-1', pilha('25AB188', '12SC', { sc: 12, bb: 0 })), 2, 'Indústria', '');
  const { fisico, movs } = await ler();
  const p = achar(fisico, 'Armazém 2', 'A2-1', '25AB188');
  assert.equal(p.qtd, '10SC'); assert.equal(p.sc, 10);
  assert.equal(movs[0].unidade, 'SC'); assert.equal(movs[0].destino, 'Indústria'); assert.equal(movs[0].tipo, 'saida');
  assert.equal(movs[0].pilha.qtd, '12SC'); assert.equal(movs[0].operador, 'Maria Op');
});

test('correção de lote e quantidade: antes/depois, motivo, usuário; histórico antigo intacto', async () => {
  const f = tela();
  const p = pilha('26S001', '20BB', { bb: 20 });
  await f.corrigirPilhaFisica(sel('Armazém 3', 'A3B11', p), { lote: '26S001A', q: 18, unidade: 'BB', motivo: 'contagem física' });
  const { fisico, movs } = await ler();
  const n = achar(fisico, 'Armazém 3', 'A3B11', '26S001A');
  assert.equal(n.qtd, '18BB'); assert.equal(n.bb, 18); assert.deepEqual(n.lotes, ['26S001A']); assert.equal(n.lote_anterior, '26S001');
  const c = movs[0];
  assert.equal(c.tipo, 'correcao'); assert.deepEqual(c.antes, { lote: '26S001', qtd: '20BB' }); assert.deepEqual(c.depois, { lote: '26S001A', qtd: '18BB' });
  assert.equal(c.delta_qtd, -2); assert.equal(c.motivo, 'contagem física'); assert.equal(c.operador_email, 'maria@x'); assert.ok(c.ts > 0);
  assert.equal(movs.at(-1).id, 'antiga'); assert.equal(movs.at(-1).lote, '26S001');       // registro antigo não é reescrito
  assert.deepEqual({ ...f.totaisMovs(movs) }, { 'Expedição|BB': 3 });                               // correção não é saída
});

test('correção bloqueada: pilha mudou, lote repetido no bloco, lote com NFC, sem motivo', async () => {
  const f = tela();
  await assert.rejects(f.corrigirPilhaFisica(sel('Armazém 3', 'A3B11', pilha('26S001', '19BB')), { lote: '26S001', q: 18, motivo: 'x' }), /mudou/);
  await assert.rejects(f.corrigirPilhaFisica(sel('Armazém 3', 'A3B11', pilha('26S001', '20BB')), { lote: '26S002', q: 20, motivo: 'x' }), /já está neste bloco/);
  const temNFC = l => l === '26S777';
  assert.match(f.validarCorrecao({ lote: '26S001', qtd: '20BB' }, { lote: '26s777', qtd: '20', motivo: 'x' }, { temNFC }).erros.join(), /NFC/);
  assert.match(f.validarCorrecao({ lote: '26S001', qtd: '20BB' }, { lote: '26S001', qtd: '18', motivo: ' ' }, {}).erros.join(), /motivo/);
  assert.match(f.validarCorrecao({ lote: '26S001', qtd: '20BB' }, { lote: '26S001', qtd: '0', motivo: 'x' }, {}).erros.join(), /maior que zero/);
  assert.match(f.validarCorrecao({ lote: '26S001', qtd: '20BB' }, { lote: '26s001', qtd: '20', motivo: 'x' }, {}).erros.join(), /Nada mudou/);
  const { fisico, movs } = await ler();
  assert.equal(achar(fisico, 'Armazém 3', 'A3B11', '26S001').qtd, '20BB'); assert.equal(movs.length, 1);
});

test('estorno devolve à pilha; não estorna duas vezes; totais ficam líquidos', async () => {
  const f = tela();
  await f.registrarMovFisico(sel('Armazém 3', 'A3B11', pilha('26S001', '20BB')), 5, 'Expedição', '');
  let { movs } = await ler();
  const saida = movs[0];
  await f.estornarSaida(saida.id, 'lançado no lote errado');
  ({ movs } = await ler());
  const { fisico } = await ler();
  assert.equal(achar(fisico, 'Armazém 3', 'A3B11', '26S001').qtd, '20BB');
  assert.equal(movs[0].tipo, 'estorno'); assert.equal(movs[0].estorno_de, saida.id); assert.equal(movs[0].motivo, 'lançado no lote errado');
  assert.ok(movs.find(m => m.id === saida.id));                                              // saída original continua
  assert.match(f.motivoNaoEstorna(movs.find(m => m.id === saida.id), movs), /já estornado/);
  await assert.rejects(f.estornarSaida(saida.id, 'de novo'), /já estornado/);
  assert.match(f.motivoNaoEstorna(movs.find(m => m.id === 'antiga'), movs), /anterior/);    // saída antiga não descontou o mapa
  assert.deepEqual({ ...f.totaisMovs(movs) }, { 'Expedição|BB': 3 });                               // 3 (antiga) + 5 − 5
});

test('estorno de saída total recria a pilha no mesmo bloco e fila, com os dados gravados', async () => {
  const f = tela();
  await f.registrarMovFisico(sel('Armazém 3', 'A3B11', pilha('26S002', '9BB')), 9, 'Transformação', '');
  let r = await ler();
  assert.equal(achar(r.fisico, 'Armazém 3', 'A3B11', '26S002'), undefined);
  await f.estornarSaida(r.movs[0].id, 'saiu por engano');
  r = await ler();
  const p = achar(r.fisico, 'Armazém 3', 'A3B11', '26S002');
  assert.equal(p.qtd, '9BB'); assert.equal(p.categoria, 'S1'); assert.equal(p.peneira, 'P2'); assert.equal(p.file, 0);
  assert.equal(p.recriada_por_estorno, r.movs[1].id); assert.equal(r.movs[0].recriada, true);
});

test('refazer: estorno + nova saída na mesma transação, ligados entre si', async () => {
  const f = tela();
  await f.registrarMovFisico(sel('Armazém 3', 'A3B11', pilha('26S001', '20BB')), 8, 'Expedição', '');
  let r = await ler();
  const orig = r.movs[0];
  await f.estornarSaida(orig.id, 'era indústria', { qtd: 6, destino: 'Indústria', obs: 'NF 9' });
  r = await ler();
  const [nova, est] = r.movs;
  assert.equal(nova.tipo, 'saida'); assert.equal(nova.destino, 'Indústria'); assert.equal(nova.qtd, 6); assert.equal(nova.refaz, orig.id);
  assert.equal(est.tipo, 'estorno'); assert.equal(est.estorno_de, orig.id); assert.equal(est.refeito_por, nova.id);
  assert.equal(achar(r.fisico, 'Armazém 3', 'A3B11', '26S001').qtd, '14BB');
  assert.deepEqual({ ...f.totaisMovs(r.movs) }, { 'Expedição|BB': 3, 'Indústria|BB': 6 });
  await assert.rejects(f.estornarSaida(orig.id, 'x', { qtd: 50, destino: 'Expedição' }), /já estornado/);
});

test('refazer com quantidade acima do saldo: nada é gravado (nem o estorno)', async () => {
  const f = tela();
  await f.registrarMovFisico(sel('Armazém 3', 'A3B11', pilha('26S001', '20BB')), 8, 'Expedição', '');
  const antes = await ler();
  await assert.rejects(f.estornarSaida(antes.movs[0].id, 'x', { qtd: 25, destino: 'Indústria' }), /supera o saldo/);
  const depois = await ler();
  assert.deepEqual(depois, antes);
});

test('cancelar cadastro manual: só sem movimentação depois do cadastro; fica no histórico', async () => {
  const f = tela();
  await f.registrarMovFisico(sel('Armazém 3', 'A3B13', pilha('26S004', '7BB')), 1, 'Expedição', '');
  await assert.rejects(f.cancelarCadastroFisico(sel('Armazém 3', 'A3B13', pilha('26S004', '6BB')), 'engano'), /movimenta/);
  await assert.rejects(f.cancelarCadastroFisico(sel('Armazém 3', 'A3B11', pilha('26S001', '20BB')), 'engano'), /cadastrados no RASTREL/);
  await f.cancelarCadastroFisico(sel('Armazém 3', 'A3B12', pilha('26S003', '5BB')), 'lançado em dobro');
  const r = await ler();
  assert.equal(achar(r.fisico, 'Armazém 3', 'A3B12', '26S003'), undefined);
  assert.equal(r.movs[0].tipo, 'cancelamento'); assert.equal(r.movs[0].pilha.qtd, '5BB'); assert.equal(r.movs[0].motivo, 'lançado em dobro');
});

test('VISUALIZADOR não corrige nem estorna (regras do banco)', async () => {
  const f = tela('vis', 'VISUALIZADOR');
  await assert.rejects(f.corrigirPilhaFisica(sel('Armazém 3', 'A3B11', pilha('26S001', '20BB')), { lote: '26S001', q: 19, motivo: 'x' }));
  const r = await ler();
  assert.equal(achar(r.fisico, 'Armazém 3', 'A3B11', '26S001').qtd, '20BB');
});
