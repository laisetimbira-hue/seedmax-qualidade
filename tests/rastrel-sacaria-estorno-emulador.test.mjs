// RASTREL › Estorno e correção de sacaria (só ADMIN): código real das janelas contra o emulador do
// Firestore e as regras do RASTREL (integracao/rastrel.rules). Leitura NFC simulada; dados FICTÍCIOS.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-sacaria-estorno-emulador.test.mjs"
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
const codigo = [
  ate('/* RASTREL_IMPORTAR_OC_V1', '/* /RASTREL_IMPORTAR_OC_V1 */'),
  ate('/* RASTREL_SACARIA_V1', '</script>'),
  ate('/* RASTREL_PALETE_NFC_V1', '</script>'),
  ate('/* RASTREL_CARREGAR_SC_OC_V1 —', '</script>'),
  ate('/* RASTREL_SACARIA_ESTORNO_V1', '</script>'),
].join('\n');

let env;
const P = 'demo-rastrel-sac-estorno';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const movs = (campo, v) => sem(async db => (await db.collection('sacaria_movs').where(campo, '==', v).get()).docs.map(d => ({ id: d.id, ...d.data() })));
const TS = () => firebase.firestore.FieldValue.serverTimestamp();
const itemSC = { pedido: '5001', cultivar: '95Y95IPRO (ZEUS)', cultivar_chaves: ['95Y95IPRO', 'ZEUS'], tsi: '', quantidade: 10, embalagem: '125K', embalagem_tipo: 'SC' };

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Ana Admin', email: 'ana@x', role: 'ADMIN', active: true });
    const sac = (id, x) => db.doc('sacaria/' + id).set({ tipo: 'pilha', unidade: 'SC', categoria: 'S1', peneira: '', tratamento: '', tsi: false, especie: 'Soja',
      armazem: 'Armazém 3', bloco: 'A3B1', fila: 1, status: 'em_estoque', ultimo_mov: 'semente', ...x, inicial_sc: x.saldo_sc });
    await sac('pA', { lote: '26S700A', cultivar: 'ZEUS', saldo_sc: 10 });
    await sac('palA', { tipo: 'palete', epc: 'PALA1', lote: '26S700A', cultivar: 'ZEUS', saldo_sc: 4 });
    await sac('pC', { lote: '26S900C', cultivar: 'ZEUS', saldo_sc: 7 });
    await db.doc('epcs/PALA1').set({ epc: 'PALA1', palete_id: 'palA', tipo: 'palete' });
    await db.doc('pedidos_carga/oc-9911').set({ numero_pedido: '9911', origem: 'importada_pdf', status: 'conferindo', itens_oc: [itemSC], itens_esperados: [] });
  });
});
after(async () => { await env.cleanup(); });

function tela(uid, { tag = null, ocId = 'oc-9911', resposta = 'caminhão voltou' } = {}) {
  const avisos = [], els = {};
  const g = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', value: '', disabled: false, textContent: '', children: [] });
  const perfis = { op: 'OPERADOR', adm: 'ADMIN' };
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console, g,
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => true, prompt: () => resposta,
    usuarioRastrel: () => ({ nome: uid, email: uid + '@x', uid }), window: { rastrelPerfil: perfis[uid] }, navigator: {},
  };
  const k = Object.keys(ctx);
  const api = new Function(...k, '__tag', 'let pedidoAtivo = { id: "' + ocId + '", numero: "9911", itens: [] };\n' + codigo +
    '\nlerTagPalete = async () => normEpcPal(await __tag());' +
    '\nreturn {abrirCarregarSC,lerTagCarregarSC,escolherPilhaCarregarSC,confirmarCarregarSC,abrirHistoricoSacaria,abrirEstornoSaidaSac,confirmarEstornoSaidaSac,estornarSacasDaOC,abrirCorrecaoSacaria,confirmarCorrecaoSacaria};')
    (...k.map(n => ctx[n]), async () => tag);
  return { api, g, avisos, erro: () => g('sacErro').textContent };
}
const ok = t => t.avisos.some(([x]) => x === 'ok');
async function carregar({ pilha, tag, qtd }) {
  const t = tela('op', { tag });
  await t.api.abrirCarregarSC('0');
  if (pilha) await t.api.escolherPilhaCarregarSC({ getAttribute: () => pilha });
  if (tag) await t.api.lerTagCarregarSC();
  t.g('sacQtd').value = String(qtd); t.g('sacObs').value = '';
  await t.api.confirmarCarregarSC();
  assert.ok(ok(t), t.erro());
}
async function estornar(uid, saidaId, motivo = 'lançamento errado') {
  const t = tela(uid);
  await t.api.abrirEstornoSaidaSac(saidaId);
  t.g('sacMotivo').value = motivo;
  await t.api.confirmarEstornoSaidaSac();
  return t;
}

test('preparo: OPERADOR carrega 4 SC da pilha e 4 SC do palete (palete esgota) na OC', async () => {
  await carregar({ pilha: 'pA', qtd: 4 });
  await carregar({ tag: 'PALA1', qtd: 4 });
  assert.equal((await ler('sacaria/palA')).status, 'esgotado');
  assert.equal((await ler('pedidos_carga/oc-9911')).sc_total_carregado, 8);
});

test('OPERADOR não estorna nem corrige (tela e regras)', async () => {
  const [sp] = (await movs('oc_id', 'oc-9911')).filter(m => m.sacaria_id === 'palA');
  const t = await estornar('op', sp.id);
  assert.ok(t.avisos.some(([x, m]) => x === 'err' && /Somente ADMIN/.test(m)));
  const c = tela('op'); await c.api.abrirCorrecaoSacaria('pA');
  assert.ok(c.avisos.some(([x, m]) => x === 'err' && /Somente ADMIN/.test(m)));
  const h = tela('op'); await h.api.abrirHistoricoSacaria('palA');
  assert.doesNotMatch(h.g('sacCorpo').innerHTML, /Estornar|Corrigir/);
  const db = env.authenticatedContext('op').firestore(), b = db.batch();
  b.update(db.doc('sacaria/palA'), { saldo_sc: 4, status: 'em_estoque', ultimo_mov: 'estorno-' + sp.id });
  b.set(db.doc('sacaria_movs/estorno-' + sp.id), { tipo: 'estorno', sacaria_id: 'palA', unidade: 'SC', qtd_sc: 4, saldo_antes: 0, saldo_depois: 4, estorna_mov: sp.id, motivo: 'x', operador: 'op', criado_em: TS() });
  await assert.rejects(b.commit());
  assert.equal((await ler('sacaria/palA')).saldo_sc, 0);
});

test('ADMIN estorna a saída do palete pelo histórico: volta ao estoque com a tag e a OC baixa', async () => {
  const h = tela('adm'); await h.api.abrirHistoricoSacaria('palA');
  const [sp] = (await movs('oc_id', 'oc-9911')).filter(m => m.sacaria_id === 'palA');
  assert.match(h.g('sacCorpo').innerHTML, new RegExp("abrirEstornoSaidaSac\\('" + sp.id + "'\\)"));
  assert.match(h.g('sacCorpo').innerHTML, /Corrigir saldo\/identificação \(ADMIN\)/);
  const t = await estornar('adm', sp.id, 'palete não subiu no caminhão');
  assert.ok(ok(t), JSON.stringify(t.avisos) + t.erro());
  const p = await ler('sacaria/palA');
  assert.equal(p.saldo_sc, 4); assert.equal(p.status, 'em_estoque'); assert.equal(p.epc, 'PALA1');
  const oc = await ler('pedidos_carga/oc-9911');
  assert.deepEqual(oc.sc_carregado, { 0: 4 }); assert.equal(oc.sc_total_carregado, 4); assert.equal(oc.ultimo_mov_sc, 'estorno-' + sp.id);
  const e = await ler('sacaria_movs/estorno-' + sp.id);
  assert.equal(e.tipo, 'estorno'); assert.equal(e.qtd_sc, 4); assert.equal(e.estorna_mov, sp.id); assert.equal(e.estorno_oc_id, 'oc-9911'); assert.equal(e.motivo, 'palete não subiu no caminhão');
  const h2 = tela('adm'); await h2.api.abrirHistoricoSacaria('palA');
  assert.match(h2.g('sacCorpo').innerHTML, /estornada/);
  assert.doesNotMatch(h2.g('sacCorpo').innerHTML, new RegExp("abrirEstornoSaidaSac\\('" + sp.id));
});

test('a mesma saída não se estorna duas vezes (tela e regras); estorno sem motivo não grava', async () => {
  const [sp] = (await movs('oc_id', 'oc-9911')).filter(m => m.sacaria_id === 'palA');
  const t = await estornar('adm', sp.id);
  assert.ok(!ok(t)); assert.match(t.erro(), /já foi estornada/);
  const db = env.authenticatedContext('adm').firestore(), b = db.batch();
  b.update(db.doc('sacaria/palA'), { saldo_sc: 8, status: 'em_estoque', ultimo_mov: 'estorno-' + sp.id });
  b.set(db.doc('sacaria_movs/estorno-' + sp.id), { tipo: 'estorno', sacaria_id: 'palA', unidade: 'SC', qtd_sc: 4, saldo_antes: 4, saldo_depois: 8, estorna_mov: sp.id, motivo: 'x', operador: 'adm', criado_em: TS() });
  await assert.rejects(b.commit());
  const [sa] = (await movs('oc_id', 'oc-9911')).filter(m => m.sacaria_id === 'pA');
  const t2 = await estornar('adm', sa.id, '');
  assert.ok(!ok(t2)); assert.match(t2.erro(), /motivo/);
  assert.equal((await ler('sacaria/palA')).saldo_sc, 4); assert.equal((await ler('sacaria/pA')).saldo_sc, 6);
});

test('ADMIN: "Estornar sacas" da OC devolve o que falta; rodar de novo não duplica; depois pode cancelar', async () => {
  const t = tela('adm');
  await t.api.estornarSacasDaOC('oc-9911', '9911');
  assert.ok(t.avisos.some(([x, m]) => x === 'ok' && /1 saída\(s\) da OC 9911 estornada\(s\) — 4 SC de volta/.test(m)), JSON.stringify(t.avisos));
  assert.equal((await ler('sacaria/pA')).saldo_sc, 10);
  const oc = await ler('pedidos_carga/oc-9911');
  assert.deepEqual(oc.sc_carregado, { 0: 0 }); assert.equal(oc.sc_total_carregado, 0);
  const t2 = tela('adm'); await t2.api.estornarSacasDaOC('oc-9911', '9911');
  assert.ok(t2.avisos.some(([x, m]) => x === 'warn' && /Nenhuma saca desta OC/.test(m)));
  // OC sem sacas: OPERADOR volta a poder cancelar (regra do PR C)
  await env.authenticatedContext('op').firestore().doc('pedidos_carga/oc-9911').update({ status: 'cancelado' });
  assert.equal((await ler('pedidos_carga/oc-9911')).status, 'cancelado');
  assert.equal((await movs('tipo', 'estorno')).length, 2);
});

test('ADMIN corrige saldo e lote com motivo; sem motivo ou sem mudança não grava', async () => {
  // no navegador os campos vêm preenchidos com os dados atuais; aqui o elemento é simulado
  const campos = (t, x) => Object.entries({ corSaldo: '7', corLote: '26S900C', corCultivar: 'ZEUS', corCategoria: 'S1', corPeneira: '', corTratamento: '', sacMotivo: '', ...x })
    .forEach(([id, v]) => { t.g(id).value = v; });
  const nada = tela('adm'); await nada.api.abrirCorrecaoSacaria('pC');
  campos(nada, { sacMotivo: 'conferência' });
  await nada.api.confirmarCorrecaoSacaria();
  assert.match(nada.erro(), /nada foi alterado/);
  const sem_ = tela('adm'); await sem_.api.abrirCorrecaoSacaria('pC');
  campos(sem_, { corSaldo: '5' });
  await sem_.api.confirmarCorrecaoSacaria();
  assert.match(sem_.erro(), /motivo/);
  const t = tela('adm'); await t.api.abrirCorrecaoSacaria('pC');
  campos(t, { corSaldo: '5', corLote: '26s900d', sacMotivo: 'inventário 09/12' });
  await t.api.confirmarCorrecaoSacaria();
  assert.ok(ok(t), t.erro());
  const p = await ler('sacaria/pC');
  assert.equal(p.saldo_sc, 5); assert.equal(p.lote, '26S900D');
  const [m] = await movs('tipo', 'correcao');
  assert.equal(m.qtd_sc, 2); assert.equal(m.saldo_antes, 7); assert.equal(m.saldo_depois, 5);
  assert.deepEqual(m.correcao_de, { lote: '26S900C' }); assert.deepEqual(m.correcao_para, { lote: '26S900D' });
});

test('regras: estorno com quantidade diferente, id solto ou sem baixar a OC; correção incoerente', async () => {
  await sem(async db => {
    await db.doc('sacaria/pR').set({ tipo: 'pilha', unidade: 'SC', lote: 'L', cultivar: 'ZEUS', saldo_sc: 10, inicial_sc: 10, status: 'em_estoque', ultimo_mov: 'x' });
    await db.doc('sacaria_movs/S1').set({ tipo: 'saida', sacaria_id: 'pR', unidade: 'SC', qtd_sc: 3, saldo_antes: 13, saldo_depois: 10 });
    await db.doc('sacaria_movs/S2').set({ tipo: 'saida', sacaria_id: 'pR', unidade: 'SC', qtd_sc: 2, saldo_antes: 12, saldo_depois: 10, oc_id: 'oc-9912', oc_item: '0' });
    await db.doc('pedidos_carga/oc-9912').set({ numero_pedido: '9912', status: 'expedido', itens_oc: [itemSC], sc_carregado: { 0: 2 }, sc_total_carregado: 2 });
  });
  const db = env.authenticatedContext('adm').firestore();
  const est = (movId, { qtd = 3, saldo = 13, de = 'S1', oc = false, ocMarca = true, extra = {} } = {}) => {
    const b = db.batch();
    b.update(db.doc('sacaria/pR'), { saldo_sc: saldo, status: 'em_estoque', ultimo_mov: movId });
    b.set(db.doc('sacaria_movs/' + movId), { tipo: 'estorno', sacaria_id: 'pR', unidade: 'SC', qtd_sc: qtd, saldo_antes: 10, saldo_depois: saldo, estorna_mov: de, motivo: 'x', operador: 'adm', criado_em: TS(),
      ...(ocMarca && de === 'S2' ? { estorno_oc_id: 'oc-9912' } : {}), ...extra });
    if (oc) b.update(db.doc('pedidos_carga/oc-9912'), { 'sc_carregado.0': 0, sc_total_carregado: 0, ultimo_mov_sc: movId });
    return b.commit();
  };
  await assert.rejects(est('estorno-S1', { qtd: 5, saldo: 15 }));                    // mais que a saída
  await assert.rejects(est('estorno-S1', { qtd: 3, saldo: 14 }));                    // saldo sobe diferente
  await assert.rejects(est('qualquer', {}));                                           // id solto: repetiria o estorno
  await assert.rejects(est('estorno-S1', { extra: { motivo: '' } }));                 // sem motivo
  await assert.rejects(est('estorno-S2', { qtd: 2, saldo: 12, de: 'S2' }));           // carregamento de OC sem baixar a OC
  await est('estorno-S2', { qtd: 2, saldo: 12, de: 'S2', oc: true });                 // caminho certo passa
  assert.equal((await ler('pedidos_carga/oc-9912')).sc_total_carregado, 0);
  // correção: quantidade do registro diferente da diferença de saldo
  const m = db.collection('sacaria_movs').doc(), b = db.batch();
  b.update(db.doc('sacaria/pR'), { saldo_sc: 20, status: 'em_estoque', ultimo_mov: m.id });
  b.set(m, { tipo: 'correcao', sacaria_id: 'pR', unidade: 'SC', qtd_sc: 1, saldo_antes: 12, saldo_depois: 20, motivo: 'x', operador: 'adm', criado_em: TS() });
  await assert.rejects(b.commit());
});
