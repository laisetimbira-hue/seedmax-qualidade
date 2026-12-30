// RASTREL › Palete de sacaria com tag NFC: código real das janelas contra o emulador do Firestore
// e as regras do RASTREL (integracao/rastrel.rules). Leitura NFC simulada; dados fictícios.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-palete-nfc-emulador.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const ate = (a, b) => { const i = pagina.indexOf(a); const j = pagina.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return pagina.slice(i, j); };
const codigo = ate('/* RASTREL_SACARIA_V1', '</script>') + '\n' + ate('/* RASTREL_PALETE_NFC_V1', '</script>');
const carga = [
  ate('/* RASTREL_CARGA_DISPONIVEL_V1', '/* /RASTREL_CARGA_DISPONIVEL_V1 */'),
  'let _ultimoEpcCarga = null; let _ultimoEpcCargaTs = 0; const DEBOUNCE_MS = 3000;',
  ate('async function registrarBagNaCarga(epc)', 'function atualizarKpis(){'),
].join('\n');

let env;
const P = 'demo-rastrel-palete';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const TS = () => firebase.firestore.FieldValue.serverTimestamp();

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/op2').set({ name: 'João Op', email: 'joao@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Ana Admin', email: 'ana@x', role: 'ADMIN', active: true });
    // bag novo (com registro em epcs), bag antigo (sem registro, como 394 bags reais) e bag com tag trocada
    await db.doc('bags/bn').set({ lote: 'L1', numero_bag: 'L1-01', epc: 'TAGNOVA1', status: 'em_estoque' });
    await db.doc('epcs/TAGNOVA1').set({ epc: 'TAGNOVA1', bag_id: 'bn', numero_bag: 'L1-01' });
    await db.doc('bags/ba').set({ lote: 'L1', numero_bag: 'L1-02', epc: 'TAGVELHA', status: 'expedido' });
    await db.doc('bags/bt').set({ lote: 'L1', numero_bag: 'L1-03', epc: 'TAGTROCA2', epc_anterior: 'TAGTROCA1', status: 'em_estoque' });
    // tag com texto gravado (como 3 bags reais): o identificador tem hífen e ponto
    await db.doc('bags/bx').set({ lote: '26S35B.', numero_bag: '26S35B.-04', epc: 'URL-26S35B.-04', status: 'em_estoque' });
  });
});
after(async () => { await env.cleanup(); });

function tela(uid, tagLida) {
  const avisos = [], els = {};
  const g = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', value: '', disabled: false, textContent: '', children: [],
    insertAdjacentHTML(_, h) { this._antes = (this._antes || '') + h; }, setAttribute(k, v) { this['attr_' + k] = v; } });
  const perfis = { op: 'OPERADOR', op2: 'OPERADOR', adm: 'ADMIN' };
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console, g,
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => true,
    usuarioRastrel: () => ({ nome: uid, email: uid + '@x', uid }), window: { rastrelPerfil: perfis[uid] }, navigator: {},
  };
  const k = Object.keys(ctx);
  const api = new Function(...k, codigo + '\nlerTagPalete = async () => normEpcPal(await __tag());\nreturn {abrirCadastroPalete,lerTagNovoPalete,confirmarCadastroPalete,retirarDePaleteNfc,confirmarSaidaSacaria,abrirHistoricoSacaria,set:(x)=>{_sac={..._sac,...x};}};'.replace('__tag', 'arguments[arguments.length-1]'))
    (...k.map(n => ctx[n]), async () => (typeof tagLida === 'function' ? tagLida() : tagLida));
  return { api, g, avisos, erro: () => g('sacErro').textContent };
}
async function cadastrarPalete(uid, tag, campos = {}) {
  const t = tela(uid, tag);
  t.api.abrirCadastroPalete({ armazem: 'Armazém 3', bloco: 'A3B1', filas: 1 });
  Object.entries({ sacCultivar: '95Y95IPRO', sacLote: '26S700A', sacCategoria: 'S1', sacPeneira: 'P2', sacTratamento: 'TSI A', sacEspecie: 'Soja', sacFila: '1', sacQtd: '40', sacObs: '', ...campos })
    .forEach(([id, v]) => { t.g(id).value = v; });
  await t.api.lerTagNovoPalete();
  await t.api.confirmarCadastroPalete();
  return t;
}
const paleteDa = (tag) => sem(async db => { const q = await db.collection('sacaria').where('epc', '==', tag).get(); return q.empty ? null : { id: q.docs[0].id, ...q.docs[0].data() }; });

test('cadastro: tag nova vira palete de 40 SC, com registro da tag e entrada', async () => {
  const t = await cadastrarPalete('op', 'PALETE01');
  assert.ok(t.avisos.some(([x, m]) => x === 'ok' && /Palete cadastrado.*40 SC.*PALETE01/.test(m)), JSON.stringify(t.avisos) + t.erro() + t.g('palTag').innerHTML);
  const p = await paleteDa('PALETE01');
  assert.equal(p.tipo, 'palete'); assert.equal(p.saldo_sc, 40); assert.equal(p.status, 'em_estoque');
  assert.equal((await ler('epcs/PALETE01')).palete_id, p.id);
});

test('tag já usada não vira palete: bag com registro, bag antigo sem registro, tag substituída, outro palete', async () => {
  for (const [tag, motivo] of [['TAGNOVA1', /ao bag L1-01/], ['TAGVELHA', /ao bag L1-02/], ['TAGTROCA1', /substituída\) no bag L1-03/], ['PALETE01', /a outro palete/], ['url-26S35B.-04', /ao bag 26S35B.-04/]]) {
    const t = await cadastrarPalete('op', tag, { sacLote: 'X' + tag });
    assert.match(t.g('palTag').innerHTML, motivo, tag);
    assert.ok(!t.avisos.some(([x]) => x === 'ok'), tag);
    assert.match(t.erro(), /Leia a tag/, tag);
  }
  assert.equal((await sem(async db => (await db.collection('sacaria').where('tipo', '==', 'palete').get()).size)), 1);
  assert.equal(await ler('epcs/TAGVELHA'), null);                    // bag antigo continua como estava
});

test('dois aparelhos vinculando a mesma tag nova: só um palete', async () => {
  const [a, b] = await Promise.all([cadastrarPalete('op', 'PALETE02', { sacLote: 'LA' }), cadastrarPalete('op2', 'PALETE02', { sacLote: 'LB' })]);
  const oks = [a, b].filter(t => t.avisos.some(([x]) => x === 'ok')).length;
  assert.equal(oks, 1, a.erro() + ' | ' + b.erro());
  assert.equal((await sem(async db => (await db.collection('sacaria').where('epc', '==', 'PALETE02').get()).size)), 1);
});

test('retiradas parciais pela tag, vinculadas à OC: 40 → 37 → 32; histórico por OC', async () => {
  for (const [q, oc] of [[3, '7899'], [5, '7900']]) {
    const t = tela('op', 'PALETE01');
    await t.api.retirarDePaleteNfc();
    t.g('sacQtd').value = String(q); t.api.set({ destino: 'Expedição' }); t.g('sacOC').value = oc; t.g('sacObs').value = '';
    await t.api.confirmarSaidaSacaria();
    assert.ok(t.avisos.some(([x]) => x === 'ok'), JSON.stringify(t.avisos) + t.erro());
  }
  const p = await paleteDa('PALETE01');
  assert.equal(p.saldo_sc, 32);
  const h = tela('op');
  await h.api.abrirHistoricoSacaria(p.id);
  assert.match(h.g('sacCorpo').innerHTML, /Por OC:<\/b> OC 7899: 3 SC · OC 7900: 5 SC|Por OC:<\/b> OC 7900: 5 SC · OC 7899: 3 SC/);
  assert.match(h.g('sacCorpo').innerHTML, /Palete NFC · tag/);
});

test('tag que não é de palete na retirada: avisa e não abre nada', async () => {
  const t = tela('op', 'TAGNOVA1');
  await t.api.retirarDePaleteNfc();
  assert.ok(t.avisos.some(([x, m]) => x === 'err' && /é do bag L1-01, não de palete/.test(m)));
});

test('tag de palete lida na conferência de bags: aviso, sem item nem divergência', async () => {
  const avisos = [];
  const ctx = { db: env.authenticatedContext('op').firestore(), firebase, console, getDocs: q => q.get(), query: (r, ...f) => f.reduce((q, x) => x(q), r),
    where: (a, o, v) => q => q.where(a, o, v), collection: (db, p) => db.collection(p), flash: (m, t) => avisos.push([t, m]),
    atualizarKpis() {}, renderDivs() {}, renderLidos() {}, renderProgressoCultivares() {}, navigator: { onLine: true }, localStorage: { getItem: () => null } };
  const k = Object.keys(ctx);
  const api = new Function(...k, 'let itensOC=[], pedidoAtivo={id:"oc1",numero:"1",itens:[]}, cargaLidos=[], cargaDivs=[];\n' + carga + '\nreturn {registrarBagNaCarga, estado:()=>({cargaLidos,cargaDivs})};')(...k.map(n => ctx[n]));
  await api.registrarBagNaCarga('PALETE01');
  assert.deepEqual(api.estado(), { cargaLidos: [], cargaDivs: [] });
  assert.ok(avisos.some(([t, m]) => t === 'warn' && /Tag de palete de sacaria \(lote 26S700A, 32 SC\)/.test(m)), JSON.stringify(avisos));
});

test('regras: tag nunca muda de dono; palete só com tag nova registrada junto; troca de tag de bag continua', async () => {
  const db = env.authenticatedContext('op').firestore();
  const p1 = await paleteDa('PALETE01');
  // reapontar tag de bag ou de palete
  await assert.rejects(db.doc('epcs/TAGNOVA1').set({ epc: 'TAGNOVA1', bag_id: 'outro', numero_bag: 'X' }));
  await assert.rejects(db.doc('epcs/PALETE01').set({ epc: 'PALETE01', palete_id: 'outro' }));
  await assert.rejects(db.doc('epcs/PALETE01').set({ epc: 'PALETE01', bag_id: 'bn' }));
  // registro de palete solto (sem o palete que aponta para a tag)
  await assert.rejects(db.doc('epcs/SOLTA01').set({ epc: 'SOLTA01', palete_id: p1.id }));
  // palete com tag já registrada (bag) ou sem registro da tag
  const novoPalete = async (tag, comEpc) => {
    const ref = db.collection('sacaria').doc(), m = db.collection('sacaria_movs').doc(), b = db.batch();
    b.set(ref, { tipo: 'palete', unidade: 'SC', epc: tag, lote: 'L', saldo_sc: 5, inicial_sc: 5, status: 'em_estoque', ultimo_mov: m.id });
    b.set(m, { tipo: 'entrada', sacaria_id: ref.id, unidade: 'SC', qtd_sc: 5, saldo_antes: 0, saldo_depois: 5, operador: 'op', criado_em: TS() });
    if (comEpc) b.set(db.doc('epcs/' + tag), { epc: tag, palete_id: ref.id });
    return b.commit();
  };
  await assert.rejects(novoPalete('TAGNOVA1', true));
  await assert.rejects(novoPalete('PALETE09', false));
  await novoPalete('PALETE09', true);                                   // caminho certo passa
  // pilha comum não pode levar tag; palete não troca de tag
  const ref = db.collection('sacaria').doc(), m = db.collection('sacaria_movs').doc(), b = db.batch();
  b.set(ref, { tipo: 'pilha', unidade: 'SC', epc: 'PALETE10', lote: 'L', saldo_sc: 5, inicial_sc: 5, status: 'em_estoque', ultimo_mov: m.id });
  b.set(m, { tipo: 'entrada', sacaria_id: ref.id, unidade: 'SC', qtd_sc: 5, saldo_antes: 0, saldo_depois: 5, operador: 'op', criado_em: TS() });
  await assert.rejects(b.commit());
  const m2 = db.collection('sacaria_movs').doc(), b2 = db.batch();
  b2.update(db.doc('sacaria/' + p1.id), { epc: 'OUTRA', ultimo_mov: m2.id });
  b2.set(m2, { tipo: 'interna', sacaria_id: p1.id, unidade: 'SC', qtd_sc: 0, saldo_antes: 32, saldo_depois: 32, operador: 'op', criado_em: TS() });
  await assert.rejects(b2.commit());
  // vinculação de bag (registro só com bag_id) e troca de tag (marca a antiga, mesmo bag) continuam
  await db.doc('epcs/TAGBAG9').set({ epc: 'TAGBAG9', bag_id: 'bt', numero_bag: 'L1-03' });
  await db.doc('epcs/TAGNOVA1').set({ epc: 'TAGNOVA1', bag_id: 'bn', numero_bag: 'L1-01', status: 'substituido' });
  assert.equal((await ler('epcs/TAGNOVA1')).status, 'substituido');
});
