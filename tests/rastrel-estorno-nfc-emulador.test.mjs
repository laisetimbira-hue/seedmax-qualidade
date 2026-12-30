// RASTREL › Estorno de saída NFC (expedição e indústria), com o código real da tela, contra o
// emulador do Firestore e as regras do RASTREL (integracao/rastrel.rules). Nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-estorno-nfc-emulador.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const estorno = [...pagina.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('RASTREL_ESTORNO_NFC_V1'));
assert.ok(estorno);
// regra da peneira (RASTREL_PENEIRA_PILHA_V1), definida no script da sacaria
const script = pagina.slice(pagina.indexOf('/* RASTREL_PENEIRA_PILHA_V1 —'), pagina.indexOf('let _sac = null;')) + estorno;

const T = (iso) => firebase.firestore.Timestamp.fromDate(new Date(iso));
let env;
const admin = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => admin(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const movsDe = (bagId) => admin(async db => (await db.collection('movimentacoes').where('bag_id', '==', bagId).get()).docs.map(d => ({ id: d.id, ...d.data() })));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rastrel-estorno', firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await admin(async db => {
    await db.doc('users/adm').set({ name: 'Ana Admin', email: 'ana@x', role: 'ADMIN', active: true });
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/vis').set({ name: 'Vis', email: 'v@x', role: 'VISUALIZADOR', active: true });
    const bag = (id, x) => db.doc('bags/' + id).set({ lote: '26S1A', numero_bag: '26S1A-' + id, epc: 'E' + id.slice(1), status: 'expedido', localizacao_atual: 'A1B' + id.slice(2), cultivar_nome: 'C1', atualizado_em: T('2026-09-10T11:22:43Z'), ...x });
    const saida = (id, bagId, iso, pedido, x = {}) => db.doc('movimentacoes/' + id).set({ bag_id: bagId, numero_bag: '26S1A-' + bagId, tipo_evento: 'saida_expedicao', observacao: 'Expedido — pedido ' + pedido, operador: 'Op', dispositivo: 'App', criado_em: T(iso), ...x });
    const item = (oc, id, bagId, x = {}) => db.doc(`pedidos_carga/${oc}/itens/${id}`).set({ bag_id: bagId, numero_bag: '26S1A-' + bagId, epc: 'E' + bagId, lote: '26S1A', cultivar: 'C1', status_validacao: 'ok', criado_em: T('2026-09-10T11:00:00Z'), ...x });
    // carga 7475: xb1 (saída em dobro), xb2, xb3 (sem posição), xb4 (depois expedido na 7480), xb9 com divergência
    await db.doc('pedidos_carga/xoc1').set({ numero_pedido: '7475', status: 'expedido', placa_veiculo: 'ABC1D23', criado_em: T('2026-09-10T10:00:00Z') });
    for (const b of ['xb1', 'xb2', 'xb3', 'xb4']) await item('xoc1', 'i' + b, b);
    await item('xoc1', 'ib9', 'xb9', { status_validacao: 'divergencia' });
    await bag('xb1'); await bag('xb2'); await bag('xb3', { localizacao_atual: '' }); await bag('xb4');
    await bag('xb9', { status: 'em_estoque' });
    await saida('s1a', 'xb1', '2026-09-10T11:22:38Z', '7475'); await saida('s1b', 'xb1', '2026-09-10T11:22:43Z', '7475');
    await saida('s2', 'xb2', '2026-09-10T11:22:40Z', '7475'); await saida('s3', 'xb3', '2026-09-10T11:22:41Z', '7475');
    await saida('s4', 'xb4', '2026-09-10T11:22:41Z', '7475');
    await saida('s4b', 'xb4', '2026-10-01T10:00:00Z', '7480', { numero_pedido: '7480', pedido_id: 'oc9' });
    // carga 7500: só xb5
    await db.doc('pedidos_carga/xoc2').set({ numero_pedido: '7500', status: 'expedido', criado_em: T('2026-11-01T10:00:00Z') });
    await item('xoc2', 'ib5', 'xb5'); await bag('xb5'); await saida('s5', 'xb5', '2026-11-01T11:00:00Z', '7500', { numero_pedido: '7500', pedido_id: 'xoc2' });
    // indústria: xb6 e xb7
    for (const b of ['xb6', 'xb7']) {
      await bag(b, { lote: '26EST9', status: 'industria', saida_industria: { destino: 'Indústria Sul' } });
      await db.doc('movimentacoes/si' + b).set({ bag_id: b, tipo_evento: 'saida_industria', destino_industria: 'Indústria Sul', operador: 'Op', criado_em: T('2026-12-08T12:00:00Z') });
    }
    await db.doc('epcs/Eb1').set({ epc: 'Eb1', bag_id: 'xb1', numero_bag: '26S1A-xb1' });
  });
});
after(async () => { await env.cleanup(); });

// Página mínima: DOM simulado e o bloco real do estorno.
function tela(uid, { confirma = true, perfil } = {}) {
  const els = {};
  const g = id => (els[id] = els[id] || { id, value: '', checked: true, style: {}, innerHTML: '', textContent: '', disabled: false, focus() {} });
  const avisos = [];
  const nomes = { adm: 'Ana Admin', op: 'Maria Op', vis: 'Vis' };
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, g, console,
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => confirma,
    localStorage: { getItem: () => null }, setTimeout,
    window: { rastrelPerfil: perfil || { adm: 'ADMIN', op: 'OPERADOR', vis: 'VISUALIZADOR' }[uid], rastrelUsuario: { uid, email: uid + '@x', nome: nomes[uid] } },
  };
  const k = Object.keys(ctx);
  const f = new Function(...k, script + '\nreturn {abrirEstornoExpedicao,abrirEstornoIndustria,carregarEstornoIndustria,marcarTodosEstorno,confirmarEstornoNfc,_get:()=>_est};')(...k.map(n => ctx[n]));
  return { f, g, avisos };
}

test('lista da carga: só bags desta carga podem ser estornados; divergência fica fora', async () => {
  const { f, g } = tela('adm');
  await f.abrirEstornoExpedicao('xoc1');
  const e = f._get();
  assert.deepEqual(e.bags.map(b => b.id).sort(), ['xb1', 'xb2', 'xb3', 'xb4']);
  assert.deepEqual(e.analise.xb1, { ok: true, saidas: ['s1a', 's1b'] });   // clique duplo: as duas saídas
  assert.match(e.analise.xb4.motivo, /outra carga \(7480\)/);
  assert.equal(g('modalEstornoNfc').style.display, 'flex');
});

test('ADMIN estorna parte da carga: bag volta ao estoque com a mesma tag; nada é apagado', async () => {
  const antesItens = await admin(async db => (await db.collection('pedidos_carga/xoc1/itens').get()).docs.map(d => d.data()));
  const { f, g, avisos } = tela('adm');
  await f.abrirEstornoExpedicao('xoc1');
  f._get().marcados = new Set(['xb1']);
  g('estMotivo').value = 'carga voltou';
  await f.confirmarEstornoNfc();
  assert.ok(avisos.some(([t]) => t === 'ok'), JSON.stringify(avisos));
  const xb1 = await ler('bags/xb1');
  assert.equal(xb1.status, 'em_estoque');
  assert.equal(xb1.epc, 'Eb1');
  assert.equal(xb1.localizacao_atual, 'A1B1');
  assert.equal(xb1.ultimo_estorno.motivo, 'carga voltou');
  assert.equal(xb1.ultimo_estorno.operador, 'Ana Admin');
  assert.ok(xb1.ultimo_estorno.em.toDate);
  const movs = await movsDe('xb1');
  const est = movs.filter(m => m.tipo_evento === 'estorno_expedicao');
  assert.equal(est.length, 1);
  assert.deepEqual(est[0].estorno_de, ['s1a', 's1b']);
  assert.equal(est[0].numero_pedido, '7475');
  assert.equal(est[0].pedido_id, 'xoc1');
  assert.ok(est[0].criado_em.toDate);
  assert.equal(movs.filter(m => m.tipo_evento === 'saida_expedicao').length, 2);     // saídas originais continuam
  const oc = await ler('pedidos_carga/xoc1');
  assert.equal(oc.status, 'expedido');                    // parcial: a carga continua expedida
  assert.equal(oc.bags_estornados, 1);
  assert.deepEqual(oc.estornos[0].bag_ids, ['xb1']);
  assert.equal(oc.estornos[0].motivo, 'carga voltou');
  const depoisItens = await admin(async db => (await db.collection('pedidos_carga/xoc1/itens').get()).docs.map(d => d.data()));
  assert.deepEqual(depoisItens, antesItens);              // itens da carga intocados
  assert.deepEqual(await ler('epcs/Eb1'), { epc: 'Eb1', bag_id: 'xb1', numero_bag: '26S1A-xb1' });
  assert.equal((await ler('bags/xb2')).status, 'expedido');
});

test('não estorna duas vezes', async () => {
  const { f } = tela('adm');
  await f.abrirEstornoExpedicao('xoc1');
  assert.equal(f._get().analise.xb1.ok, false);
  assert.equal(f._get().analise.xb1.motivo, 'já está em estoque');
});

test('bag sem posição exige a posição; sem motivo ou sem confirmação nada é gravado', async () => {
  const antes = await admin(async db => (await db.collection('movimentacoes').get()).size);
  for (const [motivo, pos, confirma] of [['', 'A2B3', true], ['x', '', true], ['x', 'A2B3', false]]) {
    const { f, g } = tela('adm', { confirma });
    await f.abrirEstornoExpedicao('xoc1');
    f._get().marcados = new Set(['xb3']);
    g('estMotivo').value = motivo; g('estPosicao').value = pos;
    await f.confirmarEstornoNfc();
  }
  assert.equal(await admin(async db => (await db.collection('movimentacoes').get()).size), antes);
  assert.equal((await ler('bags/xb3')).status, 'expedido');
  const { f, g } = tela('adm');
  await f.abrirEstornoExpedicao('xoc1');
  f._get().marcados = new Set(['xb3']);
  g('estMotivo').value = 'lançado errado'; g('estPosicao').value = ' a2 b3 ';
  await f.confirmarEstornoNfc();
  const xb3 = await ler('bags/xb3');
  assert.equal(xb3.status, 'em_estoque');
  assert.equal(xb3.localizacao_atual, 'A2B3');
});

test('bag alterado depois da consulta: nenhum bag volta (tudo ou nada)', async () => {
  const { f, g, avisos } = tela('adm');
  await f.abrirEstornoExpedicao('xoc1');
  f._get().marcados = new Set(['xb2']);
  await admin(db => db.doc('bags/xb2').update({ atualizado_em: T('2026-12-09T12:00:00Z') }));   // outro aparelho mexeu
  g('estMotivo').value = 'x';
  await f.confirmarEstornoNfc();
  assert.ok(avisos.some(([t, m]) => t === 'alert' && /Nada foi alterado/.test(m)), JSON.stringify(avisos));
  assert.equal((await ler('bags/xb2')).status, 'expedido');
  assert.equal((await ler('pedidos_carga/xoc1')).estornos.length, 2);
});

test('todos os bags da carga estornados: carga fica "estornado"', async () => {
  const { f, g } = tela('adm');
  await f.abrirEstornoExpedicao('xoc2');
  f.marcarTodosEstorno(true);
  assert.deepEqual([...f._get().marcados], ['xb5']);
  g('estMotivo').value = 'pedido cancelado pelo cliente';
  await f.confirmarEstornoNfc();
  const oc = await ler('pedidos_carga/xoc2');
  assert.equal(oc.status, 'estornado');
  assert.equal(oc.status_antes_estorno, 'expedido');
  assert.equal((await ler('bags/xb5')).status, 'em_estoque');
});

test('ADMIN estorna saída para indústria: só o bag marcado volta', async () => {
  const { f, g, avisos } = tela('adm');
  f.abrirEstornoIndustria({ lote: '26est9' });
  await f.carregarEstornoIndustria();
  assert.deepEqual(f._get().bags.map(b => b.id).sort(), ['xb6', 'xb7']);
  f._get().marcados = new Set(['xb6']);
  g('estMotivo').value = 'indústria recusou';
  await f.confirmarEstornoNfc();
  assert.ok(avisos.some(([t]) => t === 'ok'), JSON.stringify(avisos));
  assert.equal((await ler('bags/xb6')).status, 'em_estoque');
  assert.equal((await ler('bags/xb7')).status, 'industria');
  const est = (await movsDe('xb6')).filter(m => m.tipo_evento === 'estorno_industria');
  assert.equal(est.length, 1);
  assert.deepEqual(est[0].estorno_de, ['sixb6']);
  assert.equal(est[0].destino_industria, 'Indústria Sul');
});

test('OPERADOR com a tela burlada: as regras barram e nada muda em bags, movimentações nem carga', async () => {
  const antes = await admin(async db => ({
    bag: (await db.doc('bags/xb2').get()).data(), oc: (await db.doc('pedidos_carga/xoc1').get()).data(),
    movs: (await db.collection('movimentacoes').get()).size,
  }));
  const { f, g, avisos } = tela('op', { perfil: 'ADMIN' });   // finge ser ADMIN na tela
  await f.abrirEstornoExpedicao('xoc1');
  assert.equal(f._get().analise.xb2.ok, true);
  f._get().marcados = new Set(['xb2']);
  g('estMotivo').value = 'tentativa do operador';
  await f.confirmarEstornoNfc();
  assert.ok(avisos.some(([t, m]) => t === 'alert' && /sem permissão/.test(m) && /Nada foi alterado/.test(m)), JSON.stringify(avisos));
  const depois = await admin(async db => ({
    bag: (await db.doc('bags/xb2').get()).data(), oc: (await db.doc('pedidos_carga/xoc1').get()).data(),
    movs: (await db.collection('movimentacoes').get()).size,
  }));
  assert.deepEqual(depois, antes);
  // indústria também
  const t2 = tela('op', { perfil: 'ADMIN' });
  t2.f.abrirEstornoIndustria({ lote: '26est9' });
  await t2.f.carregarEstornoIndustria();
  t2.f._get().marcados = new Set(['xb7']);
  t2.g('estMotivo').value = 'x';
  await t2.f.confirmarEstornoNfc();
  assert.equal((await ler('bags/xb7')).status, 'industria');
});

test('OPERADOR e VISUALIZADOR não estornam pela tela; VISUALIZADOR é barrado pelas regras', async () => {
  for (const uid of ['op', 'vis']) {
    const { f, g, avisos } = tela(uid);
    await f.abrirEstornoExpedicao('xoc1');
    assert.notEqual(g('modalEstornoNfc').style.display, 'flex');
    assert.ok(avisos.some(([t, m]) => t === 'err' && /Somente ADMIN/.test(m)));
  }
  // mesmo que a tela fosse burlada, o VISUALIZADOR não grava (regras atuais)
  const { f, g } = tela('vis', { perfil: 'ADMIN' });
  await f.abrirEstornoExpedicao('xoc1');
  f._get().marcados = new Set(['xb2']);
  g('estMotivo').value = 'x';
  await f.confirmarEstornoNfc();
  assert.equal((await ler('bags/xb2')).status, 'expedido');
  await assertFails(env.authenticatedContext('vis').firestore().doc('bags/xb2').update({ status: 'em_estoque' }));
});
