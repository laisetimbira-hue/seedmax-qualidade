// RASTREL › Saída para Indústria e observação do mapa, com o código real da tela, contra o
// emulador do Firestore e as regras do RASTREL (integracao/rastrel.rules). Nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-industria-emulador.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const fim = html.indexOf('"', ini);
const pagina = html.slice(0, ini) + html.slice(fim);
const mapa = html.slice(ini, fim).replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const scriptInd = [...pagina.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('RASTREL_INDUSTRIA_V1'));
const trecho = (f, a, b) => { const i = f.indexOf(a), j = f.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return f.slice(i, j); };

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rastrel', firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/vis').set({ name: 'Vis', email: 'v@x', role: 'VISUALIZADOR', active: true });
    for (let i = 1; i <= 4; i++)
      await db.doc('bags/b' + i).set({ lote: '26AB19', numero_bag: '26AB19-0' + i, epc: 'E' + i, status: 'em_estoque', localizacao_atual: 'A3B12', categoria: 'BS', cultivar_nome: 'REPONTE' });
    await db.doc('bags/b5').set({ lote: '26AB19', numero_bag: '26AB19-05', epc: null, status: 'aguardando_tag', localizacao_atual: 'A3B12' });
    await db.doc('epcs/E1').set({ epc: 'E1', bag_id: 'b1', numero_bag: '26AB19-01' });
    await db.doc('mapa/estado').set({ movs: [{ id: 'm-antiga', destino: 'Expedição', lote: '26S1A', qtd: 3 }], notas: { 'Armazém 3|A3B11|26S1A': 'antiga' }, updatedAt: 1 });
  });
});
after(async () => { await env.cleanup(); });

// Página-mãe mínima: DOM simulado e o bloco real da Indústria.
function paginaIndustria(uid, confirma = true) {
  const els = {};
  const g = id => (els[id] = els[id] || { id, value: '', checked: true, style: {}, innerHTML: '', textContent: '', disabled: false, focus() {} });
  const avisos = [];
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, g, console,
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => confirma,
    localStorage: { getItem: () => null }, window: {}, setTimeout, Set, Promise,
    rastrelAuth: { currentUser: { uid, email: uid === 'op' ? 'maria@x' : 'v@x' } },
  };
  ctx.window.rastrelPerfil = uid === 'vis' ? 'VISUALIZADOR' : 'OPERADOR';
  // Mesmo "realm" do SDK (como na página real): sem vm, os objetos gravados são objetos comuns.
  const nomes = Object.keys(ctx);
  const f = new Function(...nomes, scriptInd + '\nreturn {abrirSaidaIndustria,carregarBagsIndustria,marcarTodosIndustria,confirmarSaidaIndustria,_get:()=>_ind};')(...nomes.map(k => ctx[k]));
  ctx.window.rastrelUsuario = { uid, email: 'maria@x', nome: 'Maria Op' };
  return { f, g, avisos, ctx };
}
const admin = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };

test('OPERADOR: bags marcados saem para a indústria numa transação, com histórico e autoria', async () => {
  const { f, g, avisos } = paginaIndustria('op');
  f.abrirSaidaIndustria({ lote: '26ab19', local: 'A3B12' });
  await f.carregarBagsIndustria();
  assert.equal(f._get().bags.length, 5);
  f._get().marcados = new Set(['b1', 'b2']);
  g('indDestino').value = 'Indústria Sul';
  g('indObs').value = 'NF 77';
  await f.confirmarSaidaIndustria();
  assert.ok(avisos.some(([t]) => t === 'ok'), JSON.stringify(avisos));
  const r = await admin(async db => ({
    b1: (await db.doc('bags/b1').get()).data(), b3: (await db.doc('bags/b3').get()).data(),
    movs: (await db.collection('movimentacoes').where('tipo_evento', '==', 'saida_industria').get()).docs.map(d => d.data()),
    epc: (await db.doc('epcs/E1').get()).data(),
  }));
  assert.equal(r.b1.status, 'industria');
  assert.equal(r.b1.epc, 'E1');                         // a tag continua no bag
  assert.equal(r.b1.localizacao_atual, 'A3B12');
  assert.equal(r.b1.saida_industria.destino, 'Indústria Sul');
  assert.equal(r.b1.saida_industria.operador, 'Maria Op');
  assert.ok(r.b1.saida_industria.em.toDate);           // data/hora do servidor
  assert.equal(r.b3.status, 'em_estoque');              // não marcado: intocado
  assert.equal(r.movs.length, 2);
  assert.ok(r.movs.every(m => m.operador === 'Maria Op' && m.operador_email === 'maria@x' && m.destino_industria === 'Indústria Sul' && m.criado_em.toDate));
  assert.deepEqual(r.epc, { epc: 'E1', bag_id: 'b1', numero_bag: '26AB19-01' }); // epcs não muda: tag não volta a ficar livre
});

test('bag que mudou depois da consulta: nenhum bag sai (tudo ou nada)', async () => {
  const { f, g, avisos } = paginaIndustria('op');
  f.abrirSaidaIndustria({ lote: '26AB19' });
  await f.carregarBagsIndustria();
  f._get().marcados = new Set(['b3', 'b4']);
  await admin(db => db.doc('bags/b4').update({ status: 'expedido' }));   // outro aparelho expediu b4
  g('indDestino').value = 'Indústria Sul';
  await f.confirmarSaidaIndustria();
  assert.ok(avisos.some(([t, m]) => t === 'alert' && /Nada foi alterado/.test(m)));
  const b3 = await admin(async db => (await db.doc('bags/b3').get()).data());
  assert.equal(b3.status, 'em_estoque');
});

test('sem indústria de destino ou sem confirmação: nada é gravado', async () => {
  const antes = await admin(async db => (await db.collection('movimentacoes').get()).size);
  for (const [destino, confirma] of [['', true], ['Indústria Sul', false]]) {
    const { f, g } = paginaIndustria('op', confirma);
    f.abrirSaidaIndustria({ lote: '26AB19' });
    await f.carregarBagsIndustria();
    f._get().marcados = new Set(['b3']);
    g('indDestino').value = destino;
    await f.confirmarSaidaIndustria();
  }
  const depois = await admin(async db => (await db.collection('movimentacoes').get()).size);
  assert.equal(depois, antes);
});

test('VISUALIZADOR não abre a saída para indústria', async () => {
  const { f, avisos, g } = paginaIndustria('vis');
  f.abrirSaidaIndustria({ lote: '26AB19' });
  assert.notEqual(g('modalIndustria').style.display, 'flex');
  assert.ok(avisos.some(([t]) => t === 'err'));
});

// Observação do mapa: grava só a chave, sem tocar nas movimentações.
function mapaNotas(uid) {
  const ctx = { STATE: { preview: false, cloud: true, db: env.authenticatedContext(uid).firestore() }, firebase, window: {}, toast() {}, Date, Promise };
  ctx.window.parent = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(trecho(app, 'function sdkFirestore(', 'function filtrarMovs(') + '\nthis.__f={salvarNota,anexarMov};', ctx);
  ctx.dadosFirestore = o => JSON.parse(JSON.stringify(o));
  return ctx.__f;
}

test('observação: grava e apaga só a própria chave; movimentação gravada por outro aparelho continua', async () => {
  const m = mapaNotas('op');
  await admin(db => db.doc('mapa/estado').update({ movs: firebase.firestore.FieldValue.arrayUnion({ id: 'm-outro-aparelho', destino: 'Indústria', qtd: 2 }) }));
  await m.salvarNota('Armazém 3|A3B12|26AB19.', 'conferir lacre');
  let e = await admin(async db => (await db.doc('mapa/estado').get()).data());
  assert.equal(e.notas['Armazém 3|A3B12|26AB19.'], 'conferir lacre');
  assert.equal(e.notas['Armazém 3|A3B11|26S1A'], 'antiga');
  assert.deepEqual(e.movs.map(x => x.id), ['m-antiga', 'm-outro-aparelho']);
  await m.salvarNota('Armazém 3|A3B12|26AB19.', '');
  e = await admin(async db => (await db.doc('mapa/estado').get()).data());
  assert.equal('Armazém 3|A3B12|26AB19.' in e.notas, false);
  assert.equal(e.movs.length, 2);
  await m.anexarMov({ id: 'm-nova', destino: 'Indústria', qtd: 1 });
  e = await admin(async db => (await db.doc('mapa/estado').get()).data());
  assert.deepEqual(e.movs.map(x => x.id), ['m-nova', 'm-antiga', 'm-outro-aparelho']);
});

test('VISUALIZADOR não grava observação', async () => {
  await assert.rejects(mapaNotas('vis').salvarNota('x|y|z', 'nao'));
});
