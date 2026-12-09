// RASTREL › Carga só com bag em estoque: código real da conferência e da confirmação contra o
// emulador do Firestore e as regras do RASTREL (integracao/rastrel.rules). Nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-carga-disponivel-emulador.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const trecho = (a, b) => { const i = pagina.indexOf(a), j = pagina.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return pagina.slice(i, j); };
const codigo = [
  trecho('/* RASTREL_CARGA_DISPONIVEL_V1', '/* /RASTREL_CARGA_DISPONIVEL_V1 */'),
  trecho('let _ultimoEpcCarga = null;', 'async function registrarBagNaCarga(epc)'),
  trecho('async function registrarBagNaCarga(epc)', 'function atualizarKpis(){'),     // leitura por tag/número e validação
  trecho('async function confirmarExpedicao()', '// ── AJUSTE DE OC ──'),
].join('\n');

let env;
const P = 'demo-rastrel-carga';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const saidas = (bagId) => sem(async db => (await db.collection('movimentacoes').where('bag_id', '==', bagId).where('tipo_evento', '==', 'saida_expedicao').get()).docs.map(d => d.data()));

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/op2').set({ name: 'João Op', email: 'joao@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Ana Admin', email: 'ana@x', role: 'ADMIN', active: true });
    const bag = (id, x = {}) => db.doc('bags/' + id).set({ lote: '26S1A', numero_bag: '26S1A-' + id, epc: 'T' + id, status: 'em_estoque', cultivar_nome: 'C1 — Zeus', localizacao_atual: 'A1B1', ...x });
    await bag('k1'); await bag('k2'); await bag('k3'); await bag('k4'); await bag('k5'); await bag('k6');
    await bag('kx', { status: 'expedido', expedicao: { numero_pedido: '7000' } });
    await bag('ki', { status: 'industria' });
    for (const [id, n] of [['ocA', '8001'], ['ocB', '8002'], ['ocC', '8003'], ['ocD', '8004']])
      await db.doc('pedidos_carga/' + id).set({ numero_pedido: n, status: 'conferindo', itens_esperados: [{ cultivar: 'C1', quantidade: 2 }] });
  });
});
after(async () => { await env.cleanup(); });

// Página mínima com o código real da conferência/confirmação.
function tela(uid, ocId, numero, { confirma = true } = {}) {
  const avisos = [];
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console,
    getDocs: q => q.get(), query: (ref, ...fns) => fns.reduce((q, f) => f(q), ref), where: (f, o, v) => q => q.where(f, o, v),
    collection: (db, p) => db.collection(p), addDoc: (ref, d) => ref.add(d), serverTimestamp: () => firebase.firestore.FieldValue.serverTimestamp(),
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => confirma,
    atualizarKpis() {}, renderDivs() {}, renderLidos() {}, renderProgressoCultivares() {}, adicionarNaFila() {},
    getCronoFormatado: () => '', getAssinatura: () => null, pausarCronometro() {}, carregarMapa() {},
    setTimeout() {}, navigator: { onLine: true }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    window: { cancelarPedido() {} },
    usuarioRastrel: () => ({ nome: uid === 'op' ? 'Maria Op' : 'João Op', email: uid + '@x', uid }),
    pedidoAtivo: { id: ocId, numero, itens: [{ cultivar: 'C1', quantidade: 2 }] }, cargaLidos: [], cargaDivs: [],
  };
  const k = Object.keys(ctx).filter(n => !['pedidoAtivo', 'cargaLidos', 'cargaDivs'].includes(n));
  const f = new Function(...k, 'let pedidoAtivo, cargaLidos, cargaDivs;\n' + codigo +
    '\nreturn {registrarBagNaCarga,registrarBagNaCarga_peloNumero,confirmarExpedicao,_set:(p,l,d)=>{pedidoAtivo=p;cargaLidos=l;cargaDivs=d;},_get:()=>({cargaLidos,cargaDivs})};')(...k.map(n => ctx[n]));
  f._set(ctx.pedidoAtivo, [], []);
  return { f, avisos };
}

test('leitura: bag expedido, na indústria ou sem tag não entra na carga (nem item, nem movimentação)', async () => {
  const { f, avisos } = tela('op', 'ocA', '8001');
  await f.registrarBagNaCarga('Tkx');
  await f.registrarBagNaCarga_peloNumero('26S1A-ki');
  const { cargaLidos, cargaDivs } = f._get();
  assert.equal(cargaLidos.length, 0);
  assert.deepEqual(cargaDivs.map(d => d.motivo), ['26S1A-kx: não está em estoque (já expedido) na carga 7000', '26S1A-ki: não está em estoque (destinado à indústria)']);
  assert.ok(avisos.some(([t, m]) => t === 'err' && /não entra na carga/.test(m)));
  const itens = await sem(async db => (await db.collection('pedidos_carga/ocA/itens').get()).size);
  assert.equal(itens, 0);
  const movs = await sem(async db => (await db.collection('movimentacoes').get()).size);
  assert.equal(movs, 0);
});

test('carga normal: conferir e confirmar expede numa transação, com a marca da carga e a saída', async () => {
  const { f, avisos } = tela('op', 'ocA', '8001');
  await f.registrarBagNaCarga('Tk1');
  await f.registrarBagNaCarga('Tk2');
  assert.equal(f._get().cargaLidos.length, 2);
  await f.confirmarExpedicao();
  assert.ok(avisos.some(([t, m]) => t === 'ok' && /2 bags expedidos/.test(m)), JSON.stringify(avisos));
  const k1 = await ler('bags/k1');
  assert.equal(k1.status, 'expedido');
  assert.equal(k1.expedicao.pedido_id, 'ocA');
  assert.equal(k1.expedicao.operador, 'Maria Op');
  assert.ok(k1.expedicao.em.toDate);
  assert.equal(k1.epc, 'Tk1');                       // tag intocada
  const s = await saidas('k1');
  assert.equal(s.length, 1);
  assert.equal(s[0].numero_pedido, '8001');
  assert.equal((await ler('pedidos_carga/ocA')).status, 'expedido');
});

test('bag expedido por outra carga entre a leitura e a confirmação: nada é expedido', async () => {
  const { f, avisos } = tela('op', 'ocB', '8002');
  await f.registrarBagNaCarga('Tk3');
  await f.registrarBagNaCarga('Tk4');
  // outra carga expede k4 nesse meio-tempo
  const outro = tela('op2', 'ocC', '8003');
  await sem(db => db.doc('pedidos_carga/ocC/itens/k4').set({ bag_id: 'k4' }));
  outro.f._set({ id: 'ocC', numero: '8003', itens: [{ cultivar: 'C1', quantidade: 1 }] }, [{ epc: 'Tk4', numero: '26S1A-k4', cultivar: 'C1 — Zeus', status: 'lido' }], []);
  await outro.f.confirmarExpedicao();
  assert.equal((await ler('bags/k4')).expedicao.pedido_id, 'ocC');
  await f.confirmarExpedicao();
  assert.ok(avisos.some(([t, m]) => t === 'alert' && /Nenhum bag foi expedido/.test(m) && /26S1A-k4/.test(m)), JSON.stringify(avisos));
  assert.equal((await ler('bags/k3')).status, 'em_estoque');      // tudo ou nada
  assert.equal((await saidas('k3')).length, 0);
  assert.equal((await saidas('k4')).length, 1);                    // só a da outra carga
  assert.equal((await ler('pedidos_carga/ocB')).status, 'conferindo');
});

test('duas cargas simultâneas com o mesmo bag: só uma expede', async () => {
  const c1 = tela('op', 'ocB', '8002'), c2 = tela('op2', 'ocD', '8004');
  for (const c of [c1, c2]) c.f._set({ id: c === c1 ? 'ocB' : 'ocD', numero: c === c1 ? '8002' : '8004', itens: [{ cultivar: 'C1', quantidade: 1 }] }, [{ epc: 'Tk5', numero: '26S1A-k5', cultivar: 'C1 — Zeus', status: 'lido' }], []);
  await Promise.all([c1.f.confirmarExpedicao(), c2.f.confirmarExpedicao()]);
  const k5 = await ler('bags/k5');
  assert.equal(k5.status, 'expedido');
  assert.equal((await saidas('k5')).length, 1);
  const ok = [c1, c2].filter(c => c.avisos.some(([t]) => t === 'ok')).length;
  const recusadas = [c1, c2].filter(c => c.avisos.some(([t, m]) => t === 'alert' && /Nenhum bag foi expedido/.test(m))).length;
  assert.deepEqual([ok, recusadas], [1, 1]);
  assert.equal(k5.expedicao.pedido_id, c1.avisos.some(([t]) => t === 'ok') ? 'ocB' : 'ocD');
});

// Camada do banco: mesmo sem a tela (ou com a tela antiga em cache).
test('regras: bag só sai de em_estoque; marca da carga só nessa passagem; nada de "expedir de novo"', async () => {
  const d = env.authenticatedContext('op').firestore();
  const marca = (oc) => ({ pedido_id: oc, numero_pedido: oc, operador: 'X', em: firebase.firestore.FieldValue.serverTimestamp() });
  const TS = () => firebase.firestore.FieldValue.serverTimestamp();
  // tela antiga: expedir sem a marca
  await assertFails(d.doc('bags/k6').update({ status: 'expedido', atualizado_em: TS() }));
  // nova marca em bag já expedido (segunda carga)
  await assertFails(d.doc('bags/k1').update({ expedicao: marca('ocZ'), atualizado_em: TS() }));
  // tela antiga: "expedir de novo" um bag já expedido (só a data muda)
  await assertFails(d.doc('bags/k1').update({ status: 'expedido', atualizado_em: TS() }));
  await assertFails(d.doc('bags/ki').update({ atualizado_em: TS() }));
  // da indústria / sem tag direto para expedido ou indústria
  await sem(db => db.doc('bags/kt').set({ lote: '26S1A', status: 'aguardando_tag', epc: null }));
  await assertFails(d.doc('bags/kt').update({ status: 'expedido', expedicao: marca('ocZ') }));
  await assertFails(d.doc('bags/kt').update({ status: 'industria' }));
  // item de carga só para bag em estoque
  await assertFails(d.doc('pedidos_carga/ocD/itens/k1').set({ bag_id: 'k1', numero_bag: '26S1A-k1' }));
  await assertFails(d.doc('pedidos_carga/ocD/itens/naoexiste').set({ bag_id: 'naoexiste' }));
  // o que continua valendo
  await assertSucceeds(d.doc('pedidos_carga/ocD/itens/k6').set({ bag_id: 'k6', numero_bag: '26S1A-k6' }));
  await assertSucceeds(d.doc('bags/k6').update({ status: 'expedido', expedicao: marca('ocD'), atualizado_em: TS() }));
  await assertSucceeds(d.doc('bags/k1').update({ localizacao_atual: '', slot_posicao: null, atualizado_em: TS() }));
  await assertSucceeds(d.doc('bags/k1').update({ epc: 'Tk1b', epc_anterior: 'Tk1' }));
  await assertSucceeds(d.doc('bags/kt').update({ epc: 'Tkt', status: 'em_estoque' }));                 // vincular tag
  await assertSucceeds(d.doc('bags/kt').update({ status: 'industria', saida_industria: { destino: 'X' } }));
  // ADMIN estorna normalmente (#69) e o bag pode ser expedido de novo depois
  const a = env.authenticatedContext('adm').firestore();
  await assertSucceeds(a.doc('bags/k6').update({ status: 'em_estoque', ultimo_estorno: { motivo: 'm' }, atualizado_em: TS() }));
  await assertSucceeds(d.doc('bags/k6').update({ status: 'expedido', expedicao: marca('ocE'), atualizado_em: TS() }));
});
