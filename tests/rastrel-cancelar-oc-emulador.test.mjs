// RASTREL › Cancelar OC: código real da tela contra o emulador do Firestore e as regras do RASTREL
// (integracao/rastrel.rules). OCs, bags e usuários FICTÍCIOS. Nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-cancelar-oc-emulador.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ate = (a, b) => { const i = html.indexOf(a); const j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const codigo = [
  ate('/* RASTREL_CANCELAR_OC_V1', '/* /RASTREL_CANCELAR_OC_V1 */'),
  ate('// Limpa só a conferência deste aparelho', 'async function carregarHistoricoExpedicoes()'),
].join('\n');

let env;
const P = 'demo-rastrel-cancelar-oc';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const SC = [{ pedido: '1', cultivar: 'CULTIVAR FICTICIA', quantidade: 1, embalagem: '125K', embalagem_tipo: 'SC' }];

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Ana Admin', email: 'ana@x', role: 'ADMIN', active: true });
    await db.doc('users/vis').set({ name: 'Vera Vis', email: 'vera@x', role: 'VISUALIZADOR', active: true });
    const oc = (id, x = {}) => db.doc('pedidos_carga/' + id).set({ numero_pedido: id.slice(3), origem: 'importada_pdf', status: 'conferindo', itens_oc: SC, itens_esperados: [], ...x });
    await oc('oc-9911');                                                    // igual à 7899: só SC, nada carregado
    await oc('oc-9912', { itens_esperados: [{ cultivar: 'C2605E', quantidade: 2 }] });
    await db.doc('pedidos_carga/oc-9912/itens/bagA').set({ bag_id: 'bagA', numero_bag: '26S1A-01', status_validacao: 'lido' });
    await oc('oc-9913', { sc_total_carregado: 1, sc_carregado: { 0: 1 } });
    await oc('oc-9914', { status: 'expedido' });
    await oc('oc-9915', { status: 'aguardando' });
    await db.doc('movimentacoes/m1').set({ bag_id: 'bagB', tipo_evento: 'conferencia_carga', observacao: 'Carga — pedido 9915' });
    await oc('oc-9916', { status: 'aguardando' });
    await db.doc('bags/bagC').set({ lote: '26S1A', status: 'expedido', expedicao: { pedido_id: 'oc-9916', numero_pedido: '9916' } });
    await oc('oc-9917', { status: 'aguardando' });
    await oc('oc-9918');
    await oc('oc-9919');
  });
});
after(async () => { await env.cleanup(); });

function tela(uid, { motivo = 'OC importada por engano', ativo = null } = {}) {
  const avisos = [], els = {}, local = { expedicao_ativa: ativo ? JSON.stringify(ativo) : null };
  const g = id => (els[id] = els[id] || { id, style: {}, value: '', textContent: '', innerHTML: '' });
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console, g,
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), prompt: () => motivo, confirm: () => true,
    usuarioRastrel: () => ({ nome: uid, email: uid + '@x', uid }),
    pararNFCCarga() {}, resetarCronometro() {}, atualizarKpis() {}, renderItensOC() {}, carregarOCsAguardando() {}, carregarHistoricoExpedicoes() {},
    localStorage: { getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = v; }, removeItem: k => { delete local[k]; } },
  };
  const k = Object.keys(ctx);
  const api = new Function(...k, '__ativo', 'let pedidoAtivo = __ativo, cargaLidos = [], cargaDivs = [], itensOC = [], _ultimoEpcCarga = null, _ultimoEpcCargaTs = 0;\n' + codigo +
    '\nreturn {cancelarOC,cancelarConferencia,descartarOCLocalSeEncerrada,ativo:()=>pedidoAtivo};')(...k.map(n => ctx[n]), ativo);
  return { api, g, avisos, local, alertas: () => avisos.filter(([t]) => t === 'alert').map(([, m]) => m).join('\n') };
}

test('cancelar da conferência (caso da 7899): grava cancelado com motivo e limpa o aparelho; não volta', async () => {
  const t = tela('op', { ativo: { id: 'oc-9911', numero: '9911', itens: [] } });
  await t.api.cancelarConferencia();
  const oc = await ler('pedidos_carga/oc-9911');
  assert.equal(oc.status, 'cancelado');
  assert.equal(oc.status_antes_cancelamento, 'conferindo');
  assert.equal(oc.cancelamento.motivo, 'OC importada por engano');
  assert.equal(oc.cancelamento.origem, 'conferencia');
  assert.deepEqual(oc.cancelamento.por, { nome: 'op', email: 'op@x', uid: 'op' });
  assert.ok(oc.cancelamento.em);
  assert.deepEqual(oc.itens_oc, SC);                                         // resto da OC intacto
  assert.equal(t.api.ativo(), null); assert.equal(t.local.expedicao_ativa, undefined);
  assert.equal(t.g('conferenciaPainel').style.display, 'none');
  // ao reabrir a Expedição a consulta de OC em conferência não a acha mais
  const conf = await sem(async db => (await db.collection('pedidos_carga').where('status', '==', 'conferindo').get()).docs.map(d => d.id));
  assert.ok(!conf.includes('oc-9911'));
  // cancelar de novo: bloqueado, nada muda
  const t2 = tela('op'); assert.equal(await t2.api.cancelarOC('oc-9911', '9911', 'lista'), false);
  assert.match(t2.alertas(), /está cancelado/);
});

test('bloqueios: bag conferido, SC carregada (até ADMIN), OC expedida, movimentação e bag expedido — nada grava', async () => {
  const casos = [['oc-9912', /1 bag\(s\) conferido/, 'conferindo'], ['oc-9913', /1 SC carregadas/, 'conferindo'], ['oc-9914', /está expedido/, 'expedido'],
    ['oc-9915', /movimentação/, 'aguardando'], ['oc-9916', /expedido\(s\) por esta OC/, 'aguardando']];
  for (const [id, msg, st] of casos) for (const uid of ['op', 'adm']) {
    const t = tela(uid);
    assert.equal(await t.api.cancelarOC(id, id.slice(3), 'lista'), false, id);
    assert.match(t.alertas(), msg, id);
    const oc = await ler('pedidos_carga/' + id);
    assert.equal(oc.status, st, id); assert.equal(oc.cancelamento, undefined, id);
  }
  assert.ok(await ler('pedidos_carga/oc-9912/itens/bagA'));                  // item e movimentação preservados
  assert.ok(await ler('movimentacoes/m1'));
});

test('motivo obrigatório; desistir não grava; VISUALIZADOR não cancela', async () => {
  for (const motivo of ['   ', null]) {
    const t = tela('op', { motivo });
    assert.equal(await t.api.cancelarOC('oc-9917', '9917', 'lista'), false);
  }
  const v = tela('vis');
  assert.equal(await v.api.cancelarOC('oc-9917', '9917', 'lista'), false);
  assert.match(v.alertas(), /sem permissão/);
  assert.equal((await ler('pedidos_carga/oc-9917')).status, 'aguardando');
  const a = tela('adm');
  assert.equal(await a.api.cancelarOC('oc-9917', '9917', 'lista'), true);    // card da lista, ADMIN
  const oc = await ler('pedidos_carga/oc-9917');
  assert.equal(oc.status, 'cancelado'); assert.equal(oc.status_antes_cancelamento, 'aguardando'); assert.equal(oc.cancelamento.origem, 'lista');
});

test('conferência guardada no aparelho: descartada se a OC foi cancelada em outro aparelho; mantida se ainda aberta', async () => {
  await tela('op').api.cancelarOC('oc-9918', '9918', 'lista');
  const t = tela('op', { ativo: { id: 'oc-9918', numero: '9918', itens: [] } });
  assert.equal(await t.api.descartarOCLocalSeEncerrada(), true);
  assert.equal(t.api.ativo(), null); assert.equal(t.local.expedicao_ativa, undefined);
  assert.equal((await ler('pedidos_carga/oc-9918')).status, 'cancelado');     // só o aparelho foi limpo
  const u = tela('op', { ativo: { id: 'oc-9919', numero: '9919', itens: [] } });
  assert.equal(await u.api.descartarOCLocalSeEncerrada(), false);
  assert.equal(u.api.ativo().id, 'oc-9919');
  assert.equal((await ler('pedidos_carga/oc-9919')).status, 'conferindo');
});
