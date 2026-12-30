// RASTREL › Peneira única por pilha: código real da tela contra o emulador do Firestore e as regras
// do RASTREL. Dados fictícios; nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-peneira-pilha-emulador.test.mjs"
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
const pagina = html.slice(0, ini) + html.slice(fim);
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const trecho = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return t.slice(i, j); };
const CODIGO = [
  "const ORDEM = ['Armazém 2','Armazém 3','Armazém 4','Garagem'];",
  trecho(app, 'function normLote(', 'function clonar('), trecho(app, 'function numFromQtd(', 'function allBags('),
  trecho(app, 'function blockLabel(', 'function ladoRange('), trecho(app, '/* RASTREL_FILAS_V1 —', '/* RASTREL_MAPA_ORIENTACAO_V1'),
  trecho(app, 'function dadosFirestore(', 'function opcoesFila('), trecho(app, '/* RASTREL_MOV_V2 —', '/* /RASTREL_MOV_V2 */'),
  trecho(app, 'function localizarPilhaFisica(', 'function moverLoteFisico('),
].join('\n');
const SACARIA = trecho(pagina, '/* RASTREL_SACARIA_V1', '</script>');
const DIFERENTE = /Peneira diferente da pilha\. Selecione outra pilha\./;

let env;
const p = (lote, peneira, file = 0, x = {}) => ({ lote, lotes: [lote], cultivar: 'TITANIUM', categoria: 'S1', peneira, qtd: '5BB', file, raw: lote, ...x });
const FISICO = () => ({ importado_em: '2026-11-18', armazens: { 'Armazém 2': [], Garagem: [],
  'Armazém 3': [{ id: 'A3B1', nfiles: 2, pilhas: [p('A1', 'P2'), p('A2', 'P2'), p('B1', 'P1', 1)] }, { id: 'A3B2', nfiles: 2, pilhas: [p('C1', 'P1'), p('C2', 'P2'), p('D1', '', 1)] }],
  'Armazém 4': [{ id: 'A4B5', nfiles: 1, pilhas: [] }] } });
const BAGS = { n1: { lote: 'N1', numero_bag: 'N1-01', epc: 'E1', status: 'em_estoque', localizacao_atual: 'A4B5', peneira: 'P1', peso_kg: 900 } };
const adm = async fn => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = k => adm(async db => (await db.doc(k).get()).data());
const tudo = async () => [await ler('mapa/fisico'), await ler('mapa/estado'), await ler('bags/n1')];
const pilhas = async (wh, id) => (await ler('mapa/fisico')).armazens[wh].find(b => b.id === id).pilhas.map(x => [x.lote, x.peneira, x.file]);

before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-rastrel-peneira', firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } }); });
beforeEach(async () => {
  await env.clearFirestore();
  await adm(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('mapa/fisico').set(FISICO());
    await db.doc('mapa/estado').set({ movs: [{ id: 'antiga', lote: 'A1' }], notas: {}, updatedAt: 1 });
    await db.doc('bags/n1').set(BAGS.n1);
  });
});
after(async () => { await env.cleanup(); });

async function tela() {
  const db = env.authenticatedContext('op').firestore();
  const parent = { rastrelDb: db, JSON, firebase, rastrelPerfil: 'OPERADOR', rastrelUsuarioAtual: () => ({ nome: 'Maria Op', email: 'maria@x', uid: 'op' }) };
  const ctx = { STATE: { preview: false, cloud: true, db, fisico: await ler('mapa/fisico'), filasDecl: {}, bagsOk: true, sacaria: [], bags: [{ id: 'n1', ...(await ler('bags/n1')) }], movs: [] },
    window: { parent }, localStorage: { getItem: () => null }, console, firebase };
  vm.createContext(ctx);
  vm.runInContext(CODIGO + '\nthis.__f={executarMovimentoLote,conferirPeneiraPilha,registrarMovFisico,estornarSaida};', ctx);
  return ctx.__f;
}

test('mover: peneira diferente é recusada no salvar e nada muda (pilha manual e bag NFC)', async () => {
  const antes = await tudo();
  await assert.rejects((await tela()).executarMovimentoLote('B1', 'Armazém 3', 'A3B1', 0), DIFERENTE);
  await assert.rejects((await tela()).executarMovimentoLote('N1', 'Armazém 3', 'A3B1', 0), DIFERENTE);
  assert.deepEqual(await tudo(), antes);
});

test('mover: mesma peneira e pilha vazia continuam funcionando; tag e demais campos do bag iguais', async () => {
  await (await tela()).executarMovimentoLote('N1', 'Armazém 3', 'A3B1', 1);
  const { atualizado_em, fila_mapa, localizacao_atual, ...resto } = await ler('bags/n1');
  const { localizacao_atual: _, ...orig } = BAGS.n1;
  assert.deepEqual(resto, orig); assert.equal(localizacao_atual, 'A3B1'); assert.deepEqual(fila_mapa, { bloco: 'A3B1', fila: 2 });
  await (await tela()).executarMovimentoLote('D1', 'Armazém 4', 'A4B5', 0);        // vazia aceita, mesmo lote sem peneira
  assert.deepEqual(await pilhas('Armazém 4', 'A4B5'), [['D1', '', 0]]);
});

test('mover para pilha divergente ou sem peneira exige conferência', async () => {
  const antes = await tudo();
  await assert.rejects((await tela()).executarMovimentoLote('A1', 'Armazém 3', 'A3B2', 0), /peneiras divergentes.*Confira/);
  await assert.rejects((await tela()).executarMovimentoLote('A1', 'Armazém 3', 'A3B2', 1), /não informada.*Confira/);
  await assert.rejects((await tela()).executarMovimentoLote('D1', 'Armazém 3', 'A3B1', 0), /sem peneira informada/);
  assert.deepEqual(await tudo(), antes);
});

test('tela desatualizada: a pilha mudou em outro aparelho e a transação confere o que está gravado', async () => {
  const velha = await tela();                                                       // para ela, A4B5 está vazio de pilhas
  await adm(async db => { const f = FISICO(); f.armazens['Armazém 4'][0].pilhas.push(p('OUTRO', 'P2')); await db.doc('mapa/fisico').set(f); await db.doc('bags/n1').update({ localizacao_atual: '' }); });
  await assert.rejects(velha.executarMovimentoLote('B1', 'Armazém 4', 'A4B5', 0), /Confira|diferente/);
  assert.deepEqual(await pilhas('Armazém 4', 'A4B5'), [['OUTRO', 'P2', 0]]);
});

test('conferência: grava só o que a pessoa informou, com antes/depois e autor, e libera a pilha', async () => {
  const novas = (peneira) => [{ index: 2, lote: 'D1', qtd: '5BB', de: '', peneira }];
  await (await tela()).conferirPeneiraPilha('Armazém 3', 'A3B2', 1, novas('P1'), 'Conferência física');
  const { importado_em, armazens } = await ler('mapa/fisico'), esperado = FISICO();
  const { corrigido_em, ...d1 } = armazens['Armazém 3'][1].pilhas[2];
  assert.ok(corrigido_em); assert.equal(importado_em, '2026-11-18');
  esperado.armazens['Armazém 3'][1].pilhas[2] = { ...p('D1', 'P1', 1), raw: 'TITANIUM S1 P1 D1 5BB' };
  armazens['Armazém 3'][1].pilhas[2] = d1;
  assert.deepEqual(armazens, esperado.armazens);                                    // demais lotes intactos
  const { movs } = await ler('mapa/estado');
  assert.equal(movs.length, 2); assert.equal(movs[1].id, 'antiga');
  assert.deepEqual([movs[0].tipo, movs[0].antes.peneira, movs[0].depois.peneira, movs[0].operador, movs[0].motivo], ['correcao', '', 'P1', 'Maria Op', 'Conferência física']);
  await (await tela()).executarMovimentoLote('B1', 'Armazém 3', 'A3B2', 1);         // agora aceita P1
  assert.deepEqual((await pilhas('Armazém 3', 'A3B2')).filter(x => x[2] === 1), [['D1', 'P1', 1], ['B1', 'P1', 1]]);
});

test('conferência não serve para misturar pilha uniforme, nem grava sobre pilha que mudou', async () => {
  const antes = await tudo();
  await assert.rejects((await tela()).conferirPeneiraPilha('Armazém 3', 'A3B1', 0, [{ index: 0, lote: 'A1', qtd: '5BB', de: 'P2', peneira: 'P1' }], 'x'), /Mova o lote/);
  await assert.rejects((await tela()).conferirPeneiraPilha('Armazém 3', 'A3B2', 1, [{ index: 2, lote: 'D1', qtd: '9BB', de: '', peneira: 'P1' }], 'x'), /mudou/);
  assert.deepEqual(await tudo(), antes);
});

test('estorno: volta para a mesma pilha; se ela virou de outra peneira, não mistura', async () => {
  const sel = { wh: 'Armazém 3', block: { id: 'A3B1' }, p: p('B1', 'P1', 1) };
  await (await tela()).registrarMovFisico(sel, 5, 'Indústria', '');
  const id = (await ler('mapa/estado')).movs[0].id;
  await (await tela()).executarMovimentoLote('A2', 'Armazém 3', 'A3B1', 1);
  const antes = await tudo();
  await assert.rejects((await tela()).estornarSaida(id, 'erro'), DIFERENTE);
  assert.deepEqual(await tudo(), antes);
  await (await tela()).executarMovimentoLote('A2', 'Armazém 3', 'A3B1', 0);
  await (await tela()).estornarSaida(id, 'erro');
  assert.deepEqual((await pilhas('Armazém 3', 'A3B1')).filter(x => x[2] === 1), [['B1', 'P1', 1]]);
});

function telaSacaria() {
  const avisos = [], els = {}, g = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', value: '', disabled: false, textContent: '', children: [] });
  const ctx = { db: env.authenticatedContext('op').firestore(), firebase, console, g, flash: (m, t) => avisos.push([t, m]), alert() {}, confirm: () => true,
    usuarioRastrel: () => ({ nome: 'op', email: 'op@x', uid: 'op' }), window: { rastrelPerfil: 'OPERADOR' } };
  const k = Object.keys(ctx);
  return { g, avisos, ...new Function(...k, SACARIA + '\nreturn {abrirCadastroSacaria,confirmarCadastroSacaria,abrirMoverSacaria,confirmarMoverSacaria};')(...k.map(n => ctx[n])) };
}
async function cadastrarSac(fila, peneira, lote) {
  const t = telaSacaria();
  t.abrirCadastroSacaria({ armazem: 'Armazém 3', bloco: 'A3B1', filas: 2 });
  Object.entries({ sacCultivar: 'TITANIUM', sacLote: lote, sacCategoria: 'S1', sacPeneira: peneira, sacTratamento: '', sacEspecie: 'Soja', sacFila: fila, sacQtd: '10', sacObs: '' }).forEach(([i, v]) => { t.g(i).value = v; });
  await t.confirmarCadastroSacaria(); return t;
}
const sacas = () => adm(async db => (await db.collection('sacaria').get()).docs.map(d => ({ id: d.id, ...d.data() })));

test('sacaria segue a mesma regra no cadastro e ao mover', async () => {
  assert.match((await cadastrarSac('1', 'P1', 'S1')).g('sacErro').textContent, DIFERENTE);
  assert.equal((await sacas()).length, 0);
  assert.ok((await cadastrarSac('1', 'p2', 'S1')).avisos.some(a => a[0] === 'ok'));
  const [s] = await sacas(); assert.equal(s.peneira, 'P2');
  const mover = async v => { const t = telaSacaria(); await t.abrirMoverSacaria(s.id, {}); t.g('sacPara').value = JSON.stringify(v); await t.confirmarMoverSacaria(); return t; };
  assert.match((await mover({ armazem: 'Armazém 3', bloco: 'A3B1', fila: 2 })).g('sacErro').textContent, DIFERENTE);
  assert.match((await mover({ armazem: 'Armazém 3', bloco: 'A3B2', fila: 1 })).g('sacErro').textContent, /Confira/);
  assert.equal((await sacas())[0].fila, 1); assert.equal((await sacas())[0].bloco, 'A3B1');
});
