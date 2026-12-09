// RASTREL › Carregamento de sacas (SC) por OC importada: código real das janelas e da confirmação
// de expedição contra o emulador do Firestore e as regras do RASTREL (integracao/rastrel.rules).
// Leitura NFC simulada; OC, lotes e tags FICTÍCIOS. Nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-carregar-sc-oc-emulador.test.mjs"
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
  ate('/* RASTREL_CARGA_DISPONIVEL_V1', '/* /RASTREL_CARGA_DISPONIVEL_V1 */'),
  ate('let _ultimoEpcCarga = null;', 'async function registrarBagNaCarga(epc)'),
  ate('async function registrarBagNaCarga(epc)', 'function atualizarKpis(){'),
  ate('async function confirmarExpedicao()', '// ── AJUSTE DE OC ──'),
].join('\n');

let env;
const P = 'demo-rastrel-sc-oc';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const TS = () => firebase.firestore.FieldValue.serverTimestamp();
const chaves = (n) => { const m = /\(([^)]*)\)/.exec(n); const c = n.split(' ')[0]; return /\d/.test(c) ? [c, ...(m ? [m[1]] : [])] : []; };
const it = (pedido, cultivar, tsi, quantidade, embalagem, embalagem_tipo) => ({ pedido, cultivar, cultivar_chaves: chaves(cultivar), tsi, quantidade, embalagem, embalagem_tipo });
const ITENS_MISTA = [it('1001', 'C2605E', '', 2, '5,0M', 'BB'), it('1004', '95Y95IPRO (ZEUS)', '', 10, '125K', 'SC'), it('1005', 'TBIO FICTICIO', 'TSI A', 5, '125K', 'SC')];

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/op2').set({ name: 'João Op', email: 'joao@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Ana Admin', email: 'ana@x', role: 'ADMIN', active: true });
    const sac = (id, x) => db.doc('sacaria/' + id).set({ tipo: 'pilha', unidade: 'SC', categoria: 'S1', peneira: '', tratamento: '', tsi: false, especie: 'Soja',
      armazem: 'Armazém 3', bloco: 'A3B1', fila: 1, status: 'em_estoque', ultimo_mov: 'semente', ...x, inicial_sc: x.saldo_sc });
    await sac('pZeus', { lote: '26S700A', cultivar: 'ZEUS', saldo_sc: 8 });
    await sac('pOutra', { lote: '26S800B', cultivar: 'OUTRA 123X', saldo_sc: 20 });
    await sac('pTbio', { lote: '26T100A', cultivar: 'TBIO FICTICIO', tratamento: 'TSI A', tsi: true, especie: 'Trigo', saldo_sc: 9 });
    await sac('palZeus', { tipo: 'palete', epc: 'PALZEUS1', lote: '26S700A', cultivar: '95Y95IPRO — Zeus', saldo_sc: 6 });
    await sac('palOutra', { tipo: 'palete', epc: 'PALOUTRA', lote: '26S800B', cultivar: 'OUTRA 123X', saldo_sc: 6 });
    await db.doc('epcs/PALZEUS1').set({ epc: 'PALZEUS1', palete_id: 'palZeus', tipo: 'palete' });
    await db.doc('epcs/PALOUTRA').set({ epc: 'PALOUTRA', palete_id: 'palOutra', tipo: 'palete' });
    for (const id of ['k1', 'k2']) await db.doc('bags/' + id).set({ lote: '26S1A', numero_bag: '26S1A-' + id, epc: 'TK' + id, status: 'em_estoque', cultivar_nome: 'C2605 — Paganella', localizacao_atual: 'A1B1' });
    const oc = (id, numero, itens_oc, x = {}) => db.doc('pedidos_carga/' + id).set({ numero_pedido: numero, origem: 'importada_pdf', status: 'conferindo', itens_oc,
      itens_esperados: itens_oc.filter(i => i.embalagem_tipo === 'BB').map(i => ({ cultivar: i.cultivar, quantidade: i.quantidade })), ...x });
    await oc('oc-9901', '9901', ITENS_MISTA);
    await oc('oc-9902', '9902', [it('2001', 'TBIO FICTICIO', 'TSI A', 4, '125K', 'SC')]);
    await oc('oc-9903', '9903', [it('3001', '95Y95IPRO (ZEUS)', '', 3, '125K', 'SC')], { status: 'expedido' });
  });
});
after(async () => { await env.cleanup(); });

function tela(uid, ocId, { tag = null, itens = [], lidos = [] } = {}) {
  const avisos = [], els = {};
  const g = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', value: '', disabled: false, textContent: '', children: [],
    insertAdjacentHTML(_, h) { this._antes = (this._antes || '') + h; }, setAttribute(k, v) { this['attr_' + k] = v; }, getAttribute(k) { return this['attr_' + k]; } });
  const perfis = { op: 'OPERADOR', op2: 'OPERADOR', adm: 'ADMIN' };
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console, g,
    getDocs: q => q.get(), query: (r, ...f) => f.reduce((q, x) => x(q), r), where: (a, o, v) => q => q.where(a, o, v), collection: (db, p) => db.collection(p),
    serverTimestamp: () => firebase.firestore.FieldValue.serverTimestamp(),
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => true,
    atualizarKpis() {}, renderDivs() {}, renderLidos() {}, adicionarNaFila() {},
    getCronoFormatado: () => '', getAssinatura: () => null, pausarCronometro() {}, carregarMapa() {}, setTimeout() {},
    navigator: { onLine: true }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    usuarioRastrel: () => ({ nome: uid, email: uid + '@x', uid }), window: { rastrelPerfil: perfis[uid], cancelarPedido() {} },
  };
  const k = Object.keys(ctx);
  const api = new Function(...k, '__tag', 'let pedidoAtivo, cargaLidos = [], cargaDivs = [], itensOC = [];\n' + codigo +
    '\nlerTagPalete = async () => normEpcPal(await __tag());' +
    '\nreturn {abrirCarregarSC,lerTagCarregarSC,escolherPilhaCarregarSC,confirmarCarregarSC,renderSacariaOC,confirmarExpedicao,cancelarOC:typeof cancelarOC==="function"?cancelarOC:null,' +
    '_set:(p,l)=>{pedidoAtivo=p;cargaLidos=l;}};')(...k.map(n => ctx[n]), async () => (typeof tag === 'function' ? tag() : tag));
  api._set({ id: ocId, numero: ocId.slice(3), itens }, lidos);
  return { api, g, avisos, erro: () => g('sacErro').textContent };
}
async function carregar(uid, ocId, chave, { pilha, tag, qtd }) {
  const t = tela(uid, ocId, { tag });
  await t.api.abrirCarregarSC(chave);
  if (pilha) await t.api.escolherPilhaCarregarSC({ getAttribute: () => pilha });
  if (tag) await t.api.lerTagCarregarSC();
  if (qtd != null) t.g('sacQtd').value = String(qtd);
  t.g('sacObs').value = '';
  await t.api.confirmarCarregarSC();
  return t;
}
const ok = t => t.avisos.some(([x]) => x === 'ok');

test('seção da conferência: só os itens SC, com o que falta; janela lista só pilhas compatíveis', async () => {
  const t = tela('op', 'oc-9901');
  await t.api.renderSacariaOC(true);
  assert.equal(t.g('secSacariaOC').style.display, 'block');
  const h = t.g('sacariaOCLista').innerHTML;
  assert.match(h, /95Y95IPRO \(ZEUS\)[\s\S]*→ 0\/10 SC[\s\S]*Carregar sacas \(faltam 10\)/);
  assert.match(h, /TBIO FICTICIO[\s\S]*TSI A · pedido 1005[\s\S]*0\/5 SC/);
  assert.doesNotMatch(h, /C2605E/);                                         // big bag fica na conferência NFC
  await t.api.abrirCarregarSC('1');
  const j = t.g('sacCorpo').innerHTML;
  assert.match(j, /26S700A · 8 SC/); assert.match(j, /Paletes compatíveis: 26S700A · 6 SC/);
  assert.doesNotMatch(j, /26S800B|26T100A/);                                 // outra cultivar / outro TSI
  const sem = tela('op', 'oc-sem-sc'); await sem.api.renderSacariaOC(true);
  assert.equal(sem.g('secSacariaOC').style.display, 'none');                 // OC sem sacas: nada muda
});

test('carrega da pilha (sem tag) e do palete (tag): saldo cai, registro com OC e contador sobe junto', async () => {
  const a = await carregar('op', 'oc-9901', '1', { pilha: 'pZeus', qtd: 4 });
  assert.ok(ok(a), JSON.stringify(a.avisos) + a.erro());
  const b = await carregar('op', 'oc-9901', '1', { tag: 'palzeus1', qtd: 6 });
  assert.ok(ok(b), JSON.stringify(b.avisos) + b.erro() + b.g('carSCEscolha').innerHTML);
  assert.equal((await ler('sacaria/pZeus')).saldo_sc, 4);
  assert.equal((await ler('sacaria/palZeus')).saldo_sc, 0);
  assert.equal((await ler('sacaria/palZeus')).status, 'esgotado');
  const oc = await ler('pedidos_carga/oc-9901');
  assert.deepEqual(oc.sc_carregado, { 1: 10 }); assert.equal(oc.sc_total_carregado, 10);
  const movs = await sem(async db => (await db.collection('sacaria_movs').where('oc_id', '==', 'oc-9901').get()).docs.map(d => d.data()));
  assert.deepEqual(movs.map(m => [m.sacaria_id, m.qtd_sc, m.oc_item, m.numero_oc, m.destino]).sort(), [['pZeus', 4, '1', '9901', 'Expedição'], ['palZeus', 6, '1', '9901', 'Expedição']]);
  assert.equal(movs.find(m => m.sacaria_id === 'palZeus').epc, 'PALZEUS1');
  const t = tela('op', 'oc-9901'); await t.api.renderSacariaOC(true);
  assert.match(t.g('sacariaOCLista').innerHTML, /✓ 10\/10 SC/);
});

test('palete de outra cultivar, quantidade acima do que falta e OC já expedida: nada grava', async () => {
  const a = await carregar('op', 'oc-9901', '2', { tag: 'PALOUTRA', qtd: 1 });
  assert.match(a.g('carSCEscolha').innerHTML, /é OUTRA 123X · sem TSI, e o item pede TBIO FICTICIO · TSI A/);
  assert.ok(!ok(a)); assert.match(a.erro(), /Escolha a pilha ou leia a tag/);
  const b = await carregar('op', 'oc-9901', '2', { pilha: 'pTbio', qtd: 6 });
  assert.ok(!ok(b)); assert.match(b.erro(), /maior que o que falta carregar neste item \(5 SC\)/);
  const c = await carregar('op', 'oc-9903', '0', { pilha: 'pZeus', qtd: 1 });
  assert.ok(!ok(c)); assert.match(c.erro(), /está expedido/);
  assert.equal((await ler('sacaria/pTbio')).saldo_sc, 9); assert.equal((await ler('sacaria/pZeus')).saldo_sc, 4);
  assert.equal((await ler('pedidos_carga/oc-9901')).sc_carregado[2], undefined);
});

test('dois aparelhos carregando o mesmo item ao mesmo tempo: o contador nunca passa do pedido', async () => {
  const [a, b] = await Promise.all([carregar('op', 'oc-9901', '2', { pilha: 'pTbio', qtd: 3 }), carregar('op2', 'oc-9901', '2', { pilha: 'pTbio', qtd: 3 })]);
  assert.equal([a, b].filter(ok).length, 1, a.erro() + ' | ' + b.erro());
  assert.match([a, b].find(t => !ok(t)).erro(), /falta carregar neste item \(2 SC\)/);
  assert.equal((await ler('pedidos_carga/oc-9901')).sc_carregado[2], 3);
  assert.equal((await ler('sacaria/pTbio')).saldo_sc, 6);
});

test('expedição: OC mista não fecha com sacas faltando; fecha completa (bags + sacas)', async () => {
  const lidos = [{ epc: 'TKk1', numero: '26S1A-k1', cultivar: 'C2605 — Paganella', status: 'ok' }, { epc: 'TKk2', numero: '26S1A-k2', cultivar: 'C2605 — Paganella', status: 'ok' }];
  const itens = [{ cultivar: 'C2605E', quantidade: 2 }];
  const t = tela('op', 'oc-9901', { itens, lidos });
  await t.api.confirmarExpedicao();
  assert.ok(t.avisos.some(([x, m]) => x === 'alert' && /Sacas faltando:\n• TBIO FICTICIO \(TSI A\): 2 SC/.test(m)), JSON.stringify(t.avisos));
  assert.equal((await ler('bags/k1')).status, 'em_estoque'); assert.equal((await ler('pedidos_carga/oc-9901')).status, 'conferindo');
  assert.ok(ok(await carregar('op', 'oc-9901', '2', { pilha: 'pTbio', qtd: 2 })));
  const t2 = tela('op', 'oc-9901', { itens, lidos });
  await t2.api.confirmarExpedicao();
  assert.ok(t2.avisos.some(([x, m]) => x === 'ok' && /2 bags expedidos! \+ 15 SC/.test(m)), JSON.stringify(t2.avisos));
  assert.equal((await ler('bags/k1')).status, 'expedido'); assert.equal((await ler('pedidos_carga/oc-9901')).status, 'expedido');
});

test('OC só de sacas: fecha sem bag lido, só com todas as sacas', async () => {
  const t = tela('op', 'oc-9902');
  await t.api.confirmarExpedicao();
  assert.ok(t.avisos.some(([x, m]) => x === 'alert' && /Sacas faltando:\n• TBIO FICTICIO \(TSI A\): 4 SC/.test(m)), JSON.stringify(t.avisos));
  assert.ok(ok(await carregar('op', 'oc-9902', '0', { pilha: 'pTbio', qtd: 4 })));
  const t2 = tela('op', 'oc-9902');
  await t2.api.confirmarExpedicao();
  assert.ok(t2.avisos.some(([x, m]) => x === 'ok' && /OC expedida — 4 SC/.test(m)), JSON.stringify(t2.avisos));
  assert.equal((await ler('pedidos_carga/oc-9902')).status, 'expedido');
});

test('regras: contador sem registro, salto diferente da retirada, acima do pedido, OC fechada e cancelamento com sacas', async () => {
  await sem(async db => {
    await db.doc('pedidos_carga/oc-9904').set({ numero_pedido: '9904', status: 'conferindo', itens_oc: [it('4001', '95Y95IPRO (ZEUS)', '', 3, '125K', 'SC')], sc_carregado: { 0: 1 }, sc_total_carregado: 1 });
    await db.doc('sacaria/pR').set({ tipo: 'pilha', unidade: 'SC', lote: '26S700A', cultivar: 'ZEUS', saldo_sc: 10, inicial_sc: 10, status: 'em_estoque', ultimo_mov: 'x' });
  });
  const db = env.authenticatedContext('op').firestore();
  const lote = (qtdSac, qtdOC, { ocId = 'oc-9904', item = '0', semOC = false, semMovOC = false } = {}) => {
    const m = db.collection('sacaria_movs').doc(), b = db.batch();
    b.update(db.doc('sacaria/pR'), { saldo_sc: 10 - qtdSac, status: 'em_estoque', ultimo_mov: m.id });
    b.set(m, { tipo: 'saida', sacaria_id: 'pR', unidade: 'SC', qtd_sc: qtdSac, saldo_antes: 10, saldo_depois: 10 - qtdSac, operador: 'op', criado_em: TS(),
      ...(semMovOC ? {} : { oc_id: ocId, oc_item: item }) });
    if (!semOC) b.update(db.doc('pedidos_carga/' + ocId), { ['sc_carregado.' + item]: 1 + qtdOC, sc_total_carregado: 1 + qtdOC, ultimo_mov_sc: m.id });
    return b.commit();
  };
  await assert.rejects(db.doc('pedidos_carga/oc-9904').update({ 'sc_carregado.0': 3, sc_total_carregado: 3 }));       // sem registro
  await assert.rejects(lote(1, 1, { semOC: true }));                                                                 // registro com OC, OC sem contador
  await assert.rejects(lote(1, 1, { semMovOC: true }));                                                              // contador com registro sem OC
  await assert.rejects(lote(1, 2));                                                                                  // sobe mais que a retirada
  await assert.rejects(lote(3, 3));                                                                                  // passa do pedido (1 + 3 > 3)
  await assert.rejects(lote(1, 1, { ocId: 'oc-9903' }));                                                            // OC expedida
  await assert.rejects(db.doc('pedidos_carga/oc-novo').set({ numero_pedido: '1', status: 'aguardando', sc_carregado: { 0: 5 } }));
  await lote(2, 2);                                                                                                  // caminho certo passa
  assert.equal((await ler('pedidos_carga/oc-9904')).sc_carregado[0], 3);
  // cancelar OC com sacas carregadas: OPERADOR não (nem pela tela), ADMIN sim
  await assert.rejects(db.doc('pedidos_carga/oc-9904').update({ status: 'cancelado' }));
  const adm = env.authenticatedContext('adm').firestore();
  await adm.doc('pedidos_carga/oc-9904').update({ status: 'cancelado' });
  assert.equal((await ler('pedidos_carga/oc-9904')).status, 'cancelado');
});
