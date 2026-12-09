// RASTREL › Importar OC (PDF do AgroSoft): código real da tela contra o emulador do Firestore e as
// regras do RASTREL (integracao/rastrel.rules). OC fictícia; nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-importar-oc-emulador.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const html = readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const trecho = (a, b) => { const i = pagina.indexOf(a), j = pagina.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return pagina.slice(i, j); };
const codigo = trecho('/* RASTREL_IMPORTAR_OC_V1', '</script>');   // regras puras + tela da importação

let env;
const P = 'demo-rastrel-importar-oc';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'maria@x', role: 'OPERADOR', active: true });
    await db.doc('users/vis').set({ name: 'Vi Sitante', email: 'vi@x', role: 'VISUALIZADOR', active: true });
    await db.doc('bags/t1').set({ lote: 'L1', numero_bag: 'L1-01', epc: 'E1', status: 'em_estoque', cultivar_nome: '56IX58RSF I2X — Titanium', tratamento: 'TSI A.' });
    await db.doc('mapa/fisico').set({ armazens: { 'Armazém 3': [{ id: 'A3B1', pilhas: [{ cultivar: 'TITANIUM', lote: 'L9', qtd: '12BB', tsi: true, file: 0 }] }] } });
    await db.doc('pedidos_carga/antiga').set({ numero_pedido: '9800*', status: 'expedido' });   // OC antiga digitada à mão
  });
});
after(async () => { await env.cleanup(); });

const ocFicticia = (numero) => ({
  numero, emitida_em: '2026-12-01T08:15:00', emitente: { nome: 'PRODUTOR TESTE', cnpj: '000' },
  cliente: { nome: 'COOPERATIVA FICTICIA', cnpj: '00.000.000/0001-00', telefone: '', endereco: 'RUA', cidade_uf: 'CIDADE - RS' },
  transportadora: 'VEICULO PROPRIO', placa: 'ABC1D23', avisos: [],
  itens: [
    { pedido: '1', produto: 'SOJA', tsi: 'TSI A.', tsi_norm: 'A', cultivar: '56IX58RSF I2X (TITANIUM)', cultivar_chaves: ['TITANIUM', '56IX58RSF', '56IX58'], categoria: '', peneira: 'SEM', quantidade: 1, embalagem: '4MM', embalagem_tipo: 'BB', sementes_por_embalagem: 4e6, total_kg: 0 },
    { pedido: '2', produto: 'SOJA', tsi: '', tsi_norm: '', cultivar: 'C2550E', cultivar_chaves: ['C2550E', 'C2550'], categoria: '', peneira: 'SEM', quantidade: 10, embalagem: '125K', embalagem_tipo: 'SC', sementes_por_embalagem: 125e3, total_kg: 0 },
  ],
});

function tela(uid) {
  const avisos = [], els = {};
  const g = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', value: '', disabled: false, files: null, click() {} });
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console, g,
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => true,
    carregarOCsAguardando() { avisos.push(['lista']); },
    usuarioRastrel: () => ({ nome: uid === 'op' ? 'Maria Op' : 'Vi', email: uid + '@x', uid }),
    window: { rastrelPerfil: uid === 'op' ? 'OPERADOR' : 'VISUALIZADOR' },
  };
  const k = Object.keys(ctx);
  const api = new Function(...k, codigo + '\nreturn {estoqueParaOC, localizarItemOC, ocsComMesmoNumero, confirmarImportarOC, renderPreviaOC, preparar:(oc,doc,bloq)=>{_impOC={oc,doc,bloqueio:bloq||""};}, atual:()=>_impOC};')(...k.map(n => ctx[n]));
  return { api, g, avisos };
}

test('prévia lê bags NFC e mapa só para consulta', async () => {
  const { api, g } = tela('op');
  const est = await api.estoqueParaOC();
  const oc = ocFicticia('9901');
  const L = api.localizarItemOC(oc.itens[0], est.bags, est.pilhas);
  assert.equal(L.nfc, 1); assert.equal(L.mapa_bb, 12); assert.match(L.mapa_pilhas[0].local, /Armazém 3 · A3B1 · fila 1/);
  oc.itens[0]._local = L; oc.itens[1]._local = null;
  api.preparar(oc, { arquivo: 'oc.pdf', sha256: 'h1', paginas: 1 });
  api.renderPreviaOC();
  assert.match(g('ocPrevia').innerHTML, /13 BB/);
  assert.match(g('ocPrevia').innerHTML, /saca — conferência manual/);
  assert.equal(g('ocBtnConfirmar').style.display, 'block');
});

test('OPERADOR importa: OC aguardando com id fixo, sem mexer em bags', async () => {
  const { api, avisos } = tela('op');
  const oc = ocFicticia('9901'); oc.itens[0]._local = { nfc: 1 };
  api.preparar(oc, { arquivo: 'oc.pdf', sha256: 'h1', paginas: 1 });
  await api.confirmarImportarOC();
  assert.ok(avisos.some(([t, m]) => t === 'ok' && /OC 9901 importada/.test(m)), JSON.stringify(avisos));
  const d = await ler('pedidos_carga/oc-9901');
  assert.equal(d.status, 'aguardando'); assert.equal(d.origem, 'importada_pdf');
  assert.deepEqual(d.itens_esperados, [{ cultivar: '56IX58RSF I2X (TITANIUM)', quantidade: 1 }]);
  assert.equal(d.itens_oc.length, 2); assert.ok(!('_local' in d.itens_oc[0]));
  assert.equal(d.importado_por.nome, 'Maria Op'); assert.equal(d.documento.sha256, 'h1');
  assert.equal((await ler('bags/t1')).status, 'em_estoque');
  assert.equal((await sem(async db => (await db.collection('movimentacoes').get()).size)), 0);
});

test('a mesma OC não é criada duas vezes (dois aparelhos)', async () => {
  const { api, avisos } = tela('op');
  api.preparar(ocFicticia('9901'), { arquivo: 'outro.pdf', sha256: 'h2', paginas: 1 });
  await api.confirmarImportarOC();
  assert.ok(avisos.some(([t, m]) => t === 'alert' && /acabou de ser criada por outro aparelho/.test(m)), JSON.stringify(avisos));
  assert.equal((await ler('pedidos_carga/oc-9901')).documento.sha256, 'h1');
});

test('OC antiga digitada com pontuação bloqueia a importação', async () => {
  const { api } = tela('op');
  const ocs = await sem(async db => (await db.collection('pedidos_carga').get()).docs.map(d => ({ id: d.id, ...d.data() })));
  assert.deepEqual(api.ocsComMesmoNumero('9800', ocs).map(o => o.id), ['antiga']);
});

test('perfil sem operação não importa (tela e regras)', async () => {
  const { api, avisos } = tela('vis');
  api.preparar(ocFicticia('9902'), { arquivo: 'oc.pdf', sha256: 'h3', paginas: 1 });
  await api.confirmarImportarOC();
  assert.ok(avisos.some(([t, m]) => t === 'err' && /Somente ADMIN ou OPERADOR/.test(m)));
  // contornando a tela, as regras recusam
  const db = env.authenticatedContext('vis').firestore();
  await assert.rejects(db.doc('pedidos_carga/oc-9902').set({ numero_pedido: '9902', status: 'aguardando' }));
  assert.equal(await ler('pedidos_carga/oc-9902'), null);
});
