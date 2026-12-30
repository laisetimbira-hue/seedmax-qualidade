// RASTREL › Mapa físico: filas sem limite e "Mover lote" para uma fila, com o código real da tela
// contra o emulador do Firestore e as regras do RASTREL. Nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-mapa-filas-emulador.test.mjs"
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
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
  trecho('function blockLabel(', 'function ladoRange('),
  trecho('/* RASTREL_FILAS_V1 —', '/* /RASTREL_FILAS_V1 */'),
  trecho('/* RASTREL_PENEIRA_PILHA_V1 —', '/* RASTREL_MAPA_ORIENTACAO_V1'),
  trecho('function dadosFirestore(', 'function opcoesFila('),
  trecho('async function adicionarFilaFisica(', 'function editarObs('),
  trecho('/* RASTREL_MOV_V2 —', '/* /RASTREL_MOV_V2 */'),
  trecho('function localizarPilhaFisica(', 'function moverLoteFisico('),
].join('\n');

let env;
const pilha = (lote, qtd, x = {}) => ({ lote, lotes: [lote], cultivar: 'TITANIUM', peneira: 'P2', qtd, file: 0, ...x });
const FISICO = () => ({ origem: 'MAPEAMENTO.xlsx', importado_em: '2026-11-18', armazens: {
  'Armazém 2': [{ id: 'A2B5', nfiles: 0, fileira: 0, order: 0, pilhas: [] }],
  'Armazém 3': [{ id: 'A3B11', nfiles: 2, fileira: 0, order: 0, pilhas: [pilha('26S001', '20BB'), pilha('26S002', '9BB', { file: 1 })] }],
  'Armazém 4': [{ id: 'A4B5', nfiles: 1, fileira: 0, order: 0, pilhas: [pilha('26S004', '3BB')] }],
  'Garagem': [{ id: 'Fundos', nfiles: 13, fileira: 0, order: 0, pilhas: [pilha('26S003', '7BB', { file: 12 })] }],
} });
const BAG = { lote: '26N1', epc: 'E1', status: 'em_estoque', localizacao_atual: 'A4B5', numero_bag: '26N1-01', peneira: 'P2', peso_kg: 900 };
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rastrel', firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Adm', email: 'adm@x', role: 'ADMIN', active: true });
    await db.doc('mapa/fisico').set(FISICO());
    await db.doc('mapa/estado').set({ movs: [{ id: 'antiga', lote: '26S001' }], notas: {}, updatedAt: 1 });
    await db.doc('bags/n1').set(BAG);
  });
});
after(async () => { await env.cleanup(); });

const ler = async (...ks) => { const o = {}; await env.withSecurityRulesDisabled(async c => { const db = c.firestore(); for (const k of ks) o[k] = (await db.doc(k).get()).data(); }); return o; };
/* Cada chamada é uma tela recém-aberta: lê o que está no Firebase. */
async function tela() {
  const db = env.authenticatedContext('op').firestore(), alertas = [];
  const d = await ler('mapa/fisico', 'mapa/filas');
  const parent = { rastrelDb: db, JSON, firebase, rastrelPerfil: 'OPERADOR', rastrelUsuarioAtual: () => ({ nome: 'Maria Op', email: 'maria@x', uid: 'op' }) };
  const ctx = { STATE: { preview: false, cloud: true, db, fisico: d['mapa/fisico'], filasDecl: (d['mapa/filas'] || {}).blocos || {}, bags: [{ id: 'n1', ...(await ler('bags/n1'))['bags/n1'] }], movs: [] },
    window: { parent }, localStorage: { getItem: () => null }, toast() {}, closeDrawer() {}, confirm: () => true, alert: m => alertas.push(m), console, firebase };
  vm.createContext(ctx);
  vm.runInContext(CODIGO + '\nthis.__f={adicionarFilaFisica,executarMovimentoLote,totalFilas,filaDoBag};', ctx);
  return { ...ctx.__f, alertas };
}

test('filas novas em todos os armazéns: em sequência, persistidas e sem tocar no resto', async () => {
  const antes = await ler('mapa/fisico', 'mapa/estado', 'bags/n1');
  for (const [wh, id] of [['Armazém 2', 'A2B5'], ['Armazém 3', 'A3B11'], ['Armazém 3', 'A3B11'], ['Armazém 4', 'A4B5'], ['Garagem', 'Fundos']]) {
    const t = await tela(); await t.adicionarFilaFisica(id, wh); assert.deepEqual(t.alertas, []);
  }
  assert.deepEqual((await ler('mapa/filas'))['mapa/filas'].blocos,
    { 'Armazém 2': { A2B5: 2 }, 'Armazém 3': { A3B11: 4 }, 'Armazém 4': { A4B5: 2 }, 'Garagem': { Fundos: 14 } });
  assert.deepEqual(await ler('mapa/fisico', 'mapa/estado', 'bags/n1'), antes);
});

test('dois aparelhos ao mesmo tempo: só uma fila é criada', async () => {
  const a = await tela(), b = await tela();
  await Promise.all([a.adicionarFilaFisica('A4B5', 'Armazém 4'), b.adicionarFilaFisica('A4B5', 'Armazém 4')]);
  assert.equal((await ler('mapa/filas'))['mapa/filas'].blocos['Armazém 4'].A4B5, 2);
  assert.equal(a.alertas.length + b.alertas.length, 1);
});

test('mover lote manual e lote NFC para a fila nova; tag e demais campos do bag iguais', async () => {
  await (await tela()).adicionarFilaFisica('A3B11', 'Armazém 3');
  let t = await tela();
  await t.executarMovimentoLote('26S001', 'Armazém 3', 'A3B11', 2);
  t = await tela();
  await t.executarMovimentoLote('26N1', 'Armazém 3', 'A3B11', 2);
  const d = await ler('mapa/fisico', 'mapa/estado', 'bags/n1');
  assert.deepEqual(d['mapa/fisico'].armazens['Armazém 3'][0].pilhas.map(p => [p.lote, p.file, p.qtd]), [['26S002', 1, '9BB'], ['26S001', 2, '20BB']]);
  const { atualizado_em, localizacao_atual, fila_mapa, ...resto } = d['bags/n1'];
  const { localizacao_atual: _l, ...original } = BAG;
  assert.deepEqual(resto, original);
  assert.equal(localizacao_atual, 'A3B11');
  assert.deepEqual(fila_mapa, { bloco: 'A3B11', fila: 3 });
  assert.equal((await tela()).filaDoBag(d['bags/n1'], 3), 2);
  assert.deepEqual(d['mapa/estado'].movs.map(m => m.destino_fila), [3, 3, undefined]);   // histórico antigo no fim
});

test('mover para fila que não existe é recusado e nada muda', async () => {
  const antes = await ler('mapa/fisico', 'mapa/estado', 'bags/n1');
  await assert.rejects((await tela()).executarMovimentoLote('26S001', 'Armazém 3', 'A3B11', 7), /Fila 8 não existe/);
  assert.deepEqual(await ler('mapa/fisico', 'mapa/estado', 'bags/n1'), antes);
});

test('reimportação do Excel: filas criadas continuam; tela não consegue regravar o mapa importado', async () => {
  await (await tela()).adicionarFilaFisica('Fundos', 'Garagem');
  const adm = env.authenticatedContext('adm').firestore();
  await assertFails(adm.doc('mapa/fisico').set({ ...FISICO(), importado_em: '2026-12-28' }));
  await env.withSecurityRulesDisabled(c => c.firestore().doc('mapa/fisico').set({ ...FISICO(), importado_em: '2026-12-28' }));   // script com credencial de servidor
  const d = await ler('mapa/fisico', 'mapa/filas'), t = await tela();
  assert.equal(t.totalFilas(d['mapa/filas'].blocos, 'Garagem', d['mapa/fisico'].armazens.Garagem[0]), 14);
});
