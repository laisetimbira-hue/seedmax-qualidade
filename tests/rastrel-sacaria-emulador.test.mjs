// RASTREL › Sacaria (pilhas em SC): código real das janelas contra o emulador do Firestore e as
// regras do RASTREL (integracao/rastrel.rules). Dados fictícios; nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-sacaria-emulador.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const i0 = pagina.indexOf('/* RASTREL_SACARIA_V1'); const codigo = pagina.slice(i0, pagina.indexOf('</script>', i0));

let env;
const P = 'demo-rastrel-sacaria';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const movsDe = (id) => sem(async db => (await db.collection('sacaria_movs').where('sacaria_id', '==', id).get()).docs.map(d => d.data()));
const TS = () => firebase.firestore.FieldValue.serverTimestamp();

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/op2').set({ name: 'João Op', email: 'joao@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Ana Admin', email: 'ana@x', role: 'ADMIN', active: true });
    await db.doc('users/vis').set({ name: 'Vi', email: 'vi@x', role: 'VISUALIZADOR', active: true });
    await db.doc('mapa/fisico').set({ armazens: { 'Armazém 3': [{ id: 'A3B1', pilhas: [{ lote: 'XBB', qtd: '9BB', peneira: 'P2' }] }] } });
    await db.doc('bags/b1').set({ lote: '26S700A', numero_bag: '26S700A-01', epc: 'E1', status: 'em_estoque' });
  });
});
after(async () => { await env.cleanup(); });

function tela(uid, { confirma = true } = {}) {
  const avisos = [], els = {};
  const g = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', value: '', disabled: false, textContent: '', children: [] });
  const perfis = { op: 'OPERADOR', op2: 'OPERADOR', adm: 'ADMIN', vis: 'VISUALIZADOR' };
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console, g,
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => confirma,
    usuarioRastrel: () => ({ nome: uid, email: uid + '@x', uid }), window: { rastrelPerfil: perfis[uid] },
  };
  const k = Object.keys(ctx);
  const api = new Function(...k, codigo + '\nreturn {abrirCadastroSacaria,confirmarCadastroSacaria,abrirSaidaSacaria,confirmarSaidaSacaria,abrirMoverSacaria,confirmarMoverSacaria,abrirHistoricoSacaria,set:(x)=>{_sac={..._sac,...x};}};')(...k.map(n => ctx[n]));
  return { api, g, avisos, erro: () => g('sacErro').textContent };
}
async function cadastrar(uid, campos) {
  const t = tela(uid);
  t.api.abrirCadastroSacaria({ armazem: 'Armazém 3', bloco: 'A3B1', filas: 2 });
  Object.entries({ sacCultivar: '95Y95IPRO', sacLote: '26S700A', sacCategoria: 'S1', sacPeneira: 'P2', sacTratamento: 'TSI A', sacEspecie: 'Soja', sacFila: '1', sacQtd: '40', sacObs: '', ...campos })
    .forEach(([id, v]) => { t.g(id).value = v; });
  await t.api.confirmarCadastroSacaria();
  const ids = await sem(async db => (await db.collection('sacaria').get()).docs.map(d => d.id));
  return { t, ids };
}
async function sair(uid, id, qtd, destino = 'Expedição') {
  const t = tela(uid);
  await t.api.abrirSaidaSacaria(id);
  t.g('sacQtd').value = String(qtd); t.api.set({ destino }); t.g('sacObs').value = 'teste';
  await t.api.confirmarSaidaSacaria();
  return t;
}
let S1;

test('OPERADOR cadastra 40 SC: pilha e entrada gravadas juntas; mapa, bags e histórico antigo intactos', async () => {
  const { t, ids } = await cadastrar('op');
  assert.ok(t.avisos.some(([x, m]) => x === 'ok' && /40 SC/.test(m)), JSON.stringify(t.avisos) + t.erro());
  S1 = ids[0];
  const s = await ler('sacaria/' + S1);
  assert.equal(s.saldo_sc, 40); assert.equal(s.unidade, 'SC'); assert.equal(s.status, 'em_estoque'); assert.equal(s.lote, '26S700A');
  const m = await movsDe(S1);
  assert.equal(m.length, 1); assert.equal(m[0].tipo, 'entrada'); assert.equal(m[0].id, undefined);
  assert.deepEqual((await ler('mapa/fisico')).armazens['Armazém 3'][0].pilhas, [{ lote: 'XBB', qtd: '9BB', peneira: 'P2' }]);
  assert.equal((await ler('bags/b1')).status, 'em_estoque');           // lote também tem bag NFC: não bloqueia nem muda
});

test('saídas parciais sucessivas: 40 − 3 = 37, − 30 = 7; acima do saldo nada é gravado', async () => {
  let t = await sair('op', S1, 3);
  assert.ok(t.avisos.some(([x, m]) => x === 'ok' && /saldo 37 SC/.test(m)), t.erro());
  t = await sair('op2', S1, 30, 'Tratamento');
  assert.equal((await ler('sacaria/' + S1)).saldo_sc, 7);
  t = await sair('op', S1, 8);
  assert.match(t.erro(), /maior que o saldo \(7 SC\) — nada foi gravado/);
  assert.equal((await ler('sacaria/' + S1)).saldo_sc, 7);
  const m = await movsDe(S1);
  assert.deepEqual(m.filter(x => x.tipo === 'saida').map(x => [x.saldo_antes, x.qtd_sc, x.saldo_depois]).sort((a, b) => b[0] - a[0]), [[40, 3, 37], [37, 30, 7]]);
});

test('dois aparelhos ao mesmo tempo: saldo nunca negativo', async () => {
  const [a, b] = await Promise.all([sair('op', S1, 5), sair('op2', S1, 5)]);
  const s = await ler('sacaria/' + S1);
  assert.equal(s.saldo_sc, 2);
  const oks = [a, b].filter(t => t.avisos.some(([x]) => x === 'ok')).length;
  assert.equal(oks, 1, a.erro() + ' | ' + b.erro());
  assert.match([a, b].map(t => t.erro()).join(), /maior que o saldo/);
});

test('saída total esgota a pilha; esgotada não sai nem muda de lugar', async () => {
  await sair('op', S1, 2);
  const s = await ler('sacaria/' + S1);
  assert.equal(s.saldo_sc, 0); assert.equal(s.status, 'esgotado');
  const t = await sair('op', S1, 1);
  assert.match(t.erro(), /esgotada/);
});

test('mover: muda só o local, com registro; saldo igual', async () => {
  const { ids } = await cadastrar('op', { sacLote: '26S701B', sacQtd: '12' });
  const S2 = ids.find(i => i !== S1);
  const t = tela('op');
  await t.api.abrirMoverSacaria(S2, { 'Armazém 3': [{ id: 'A3B1', filas: 2 }, { id: 'A3B2', filas: 1 }] });
  t.g('sacPara').value = JSON.stringify({ armazem: 'Armazém 3', bloco: 'A3B2', fila: 1 });
  await t.api.confirmarMoverSacaria();
  const s = await ler('sacaria/' + S2);
  assert.equal(s.bloco, 'A3B2'); assert.equal(s.saldo_sc, 12);
  const m = (await movsDe(S2)).find(x => x.tipo === 'interna');
  assert.deepEqual(m.de, { armazem: 'Armazém 3', bloco: 'A3B1', fila: 1 });
});

test('regras: tela burlada não aumenta saldo, não muda lote, não pula o registro, não apaga', async () => {
  await cadastrar('op', { sacLote: '26S702C', sacQtd: '20' });
  const id = (await sem(async db => (await db.collection('sacaria').where('lote', '==', '26S702C').get()).docs[0].id));
  const db = env.authenticatedContext('op').firestore();
  const ref = db.doc('sacaria/' + id);
  const mov = (x) => ({ sacaria_id: id, unidade: 'SC', operador: 'op', criado_em: TS(), ...x });
  const tenta = async (upd, m) => { const r = db.collection('sacaria_movs').doc(); const b = db.batch(); b.update(ref, { ...upd, ultimo_mov: r.id }); b.set(r, mov(m)); return b.commit(); };
  // aumento por OPERADOR (mesmo com registro "saida")
  await assert.rejects(tenta({ saldo_sc: 25 }, { tipo: 'saida', qtd_sc: -5, saldo_antes: 20, saldo_depois: 25 }));
  // estorno/correção são só ADMIN
  await assert.rejects(tenta({ saldo_sc: 25 }, { tipo: 'estorno', qtd_sc: 5, saldo_antes: 20, saldo_depois: 25 }));
  // saldo negativo
  await assert.rejects(tenta({ saldo_sc: -1, status: 'em_estoque' }, { tipo: 'saida', qtd_sc: 21, saldo_antes: 20, saldo_depois: -1 }));
  // registro que não bate com o saldo
  await assert.rejects(tenta({ saldo_sc: 15 }, { tipo: 'saida', qtd_sc: 3, saldo_antes: 20, saldo_depois: 15 }));
  // trocar o lote (identidade) por OPERADOR
  await assert.rejects(tenta({ lote: 'OUTRO' }, { tipo: 'interna', qtd_sc: 0, saldo_antes: 20, saldo_depois: 20 }));
  // mudar a pilha sem registro novo
  await assert.rejects(ref.update({ saldo_sc: 10 }));
  // fração de saca
  await assert.rejects(tenta({ saldo_sc: 19.5 }, { tipo: 'saida', qtd_sc: 0.5, saldo_antes: 20, saldo_depois: 19.5 }));
  // registro solto (sem mexer na pilha), alterar ou apagar registro, apagar pilha
  await assert.rejects(db.collection('sacaria_movs').add(mov({ tipo: 'saida', qtd_sc: 1, saldo_antes: 20, saldo_depois: 19 })));
  const umMov = (await sem(async d => (await d.collection('sacaria_movs').where('sacaria_id', '==', id).get()).docs[0].id));
  await assert.rejects(db.doc('sacaria_movs/' + umMov).update({ obs: 'x' }));
  await assert.rejects(db.doc('sacaria_movs/' + umMov).delete());
  await assert.rejects(ref.delete());
  // pilha criada já com BB, ou sem registro de entrada
  const nova = db.collection('sacaria').doc();
  await assert.rejects(nova.set({ tipo: 'pilha', unidade: 'BB', lote: 'L', saldo_sc: 5, inicial_sc: 5, status: 'em_estoque', ultimo_mov: 'x' }));
  // saída válida pela mesma via passa (prova de que o teste exercita as regras e não um erro qualquer)
  await tenta({ saldo_sc: 15, status: 'em_estoque' }, { tipo: 'saida', qtd_sc: 5, saldo_antes: 20, saldo_depois: 15 });
  assert.equal((await ler('sacaria/' + id)).saldo_sc, 15);
  // ADMIN corrige (aumento com registro de correção; motivo obrigatório desde o PR D)
  const dba = env.authenticatedContext('adm').firestore(); const r = dba.collection('sacaria_movs').doc(); const b = dba.batch();
  b.update(dba.doc('sacaria/' + id), { saldo_sc: 16, ultimo_mov: r.id }); b.set(r, { sacaria_id: id, unidade: 'SC', operador: 'adm', criado_em: TS(), tipo: 'correcao', qtd_sc: 1, saldo_antes: 15, saldo_depois: 16, motivo: 'inventário' });
  await b.commit();
  assert.equal((await ler('sacaria/' + id)).saldo_sc, 16);
});

test('VISUALIZADOR não cadastra nem retira (tela e regras); histórico é só leitura', async () => {
  const t = tela('vis');
  t.api.abrirCadastroSacaria({ armazem: 'Armazém 3', bloco: 'A3B1', filas: 1 });
  assert.ok(t.avisos.some(([x, m]) => x === 'err' && /Somente ADMIN ou OPERADOR/.test(m)));
  const db = env.authenticatedContext('vis').firestore();
  const ref = db.collection('sacaria').doc(), r = db.collection('sacaria_movs').doc(); const b = db.batch();
  b.set(ref, { tipo: 'pilha', unidade: 'SC', lote: 'L', saldo_sc: 5, inicial_sc: 5, status: 'em_estoque', ultimo_mov: r.id });
  b.set(r, { tipo: 'entrada', sacaria_id: ref.id, unidade: 'SC', qtd_sc: 5, saldo_antes: 0, saldo_depois: 5, operador: 'vi', criado_em: TS() });
  await assert.rejects(b.commit());
  const h = tela('vis');
  await h.api.abrirHistoricoSacaria(S1);
  assert.match(h.g('sacCorpo').innerHTML, /Entrada/);
  assert.match(h.g('sacCorpo').innerHTML, /saldo 40 → 37 SC/);
});
