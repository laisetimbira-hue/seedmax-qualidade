// RASTREL › Importar OP (PDF do AgroSoft), etapa 2: código real da tela contra o emulador do
// Firestore e as regras do RASTREL (integracao/rastrel.rules). OP fictícia; nada de produção.
// Rodar (em tests/): npx firebase-tools@13 emulators:exec --only firestore --project demo-rastrel \
//   --config ../integracao/firebase.json "node --test rastrel-importar-op-emulador.test.mjs"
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
const codigo = trecho('/* RASTREL_IMPORTAR_OP_V1', '</script>');   // regras puras + tela da importação

let env;
const P = 'demo-rastrel-importar-op';
const sem = async (fn) => { let r; await env.withSecurityRulesDisabled(async c => { r = await fn(c.firestore()); }); return r; };
const ler = (p) => sem(async db => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const contar = (c) => sem(async db => (await db.collection(c).get()).size);
const MAPA = { armazens: { 'Armazém 3': [{ id: 'A3B1', pilhas: [{ cultivar: 'TESTE', lote: '99MP1', qtd: '9BB', file: 0 }] }] } };
const SAFRAS = { SOJA2526: { codigo: 'SOJA2526', nome: 'Verão 25/26', culturas: ['Soja'] }, INV2626: { codigo: 'INV2626', nome: 'Inverno 26/26', culturas: ['Aveia Branca'] } };

before(async () => {
  env = await initializeTestEnvironment({ projectId: P, firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await sem(async db => {
    await db.doc('users/op').set({ name: 'Maria Op', email: 'op@x', role: 'OPERADOR', active: true });
    await db.doc('users/adm').set({ name: 'Ana Adm', email: 'adm@x', role: 'ADMIN', active: true });
    await db.doc('users/vis').set({ name: 'Vi Sitante', email: 'vis@x', role: 'VISUALIZADOR', active: true });
    await db.doc('bags/b1').set({ lote: '99BG1', numero_bag: '99BG1-01', status: 'aguardando_tag', safra: 'INV2626' });
    await db.doc('sacaria/s1').set({ lote: '99SC1', tipo: 'pilha', status: 'em_estoque', armazem: 'Armazém 2', bloco: 'B1', fila: 1, saldo_sc: 40 });
    await db.doc('mapa/fisico').set(MAPA);
  });
});
after(async () => { await env.cleanup(); });

const lote = (l, q = 10) => ({ lote: l, unidade: 'BB700', embalagem_tipo: 'BB', kg_por_embalagem: 700, qtd_prevista: q, qtd_beneficiada_pdf: null, umidade: 0, ph: 0 });
function opFicticia(numero, lotes, sha) {
  const op = { numero, data_inicio: '2026-12-01', cultivar: 'TESTE01', categoria: 'S2', kg_beneficiar: lotes.reduce((s, l) => s + l.qtd_prevista * 700, 0),
    safra_op: '2026/2027', classificacao: '', campo: 'PRODUTOR TESTE', deposito: 'DEPOSITO TESTE', tamanho_blocos: '', solicitado_para: '', observacoes: '',
    especie: 'AVEIA BRANCA', insumos: [{ insumo: 'AVEIA BRANCA', deposito: 'DEPOSITO TESTE', unidade: 'BB700', kg: 14000, kg_beneficiada: null }],
    lotes, documento: { arquivo: 'op-' + numero + '.pdf', sha256: sha || 'h' + numero, paginas: 1 } };
  op._lido = JSON.parse(JSON.stringify({ cultivar: op.cultivar, categoria: op.categoria, campo: op.campo, lotes: op.lotes }));
  return op;
}
function tela(uid) {
  const avisos = [], els = {};
  const g = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', value: '' });
  const perfil = { op: 'OPERADOR', adm: 'ADMIN', vis: 'VISUALIZADOR' }[uid];
  const ctx = {
    db: env.authenticatedContext(uid).firestore(), firebase, console, g, SAFRAS,
    escOC: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'),
    flash: (m, t) => avisos.push([t, m]), alert: m => avisos.push(['alert', m]), confirm: () => true,
    usuarioRastrel: () => ({ nome: perfil, email: uid + '@x', uid }),
    window: { rastrelPerfil: perfil }, lerPdfOC: () => { throw new Error('sem PDF no teste'); },
  };
  const k = Object.keys(ctx);
  const api = new Function(...k, codigo + `
return { abrir: abrirImportarOP, confirmar: confirmarImportarOP, verificar: verificarDuplicidadesOP, listar: listarOPsImportadas,
  existentesParaOP, duplicidadesOP, editarLote: editarLoteOP, editarCampo: editarCampoOP, remover: removerOPDaPrevia,
  preparar: () => { _impOP = { ops: [], falhas: [], dup: [], gravadas: [] }; },
  adicionar: (...ops) => { ops.forEach(o => _impOP.ops.push(o)); }, imp: () => _impOP };`)(...k.map(n => ctx[n]));
  api.abrir();
  if(!api.imp()) api.preparar();   // perfil sem operação: a tela recusa ao abrir; o teste força a prévia para checar a gravação
  return { api, g, avisos };
}

test('OPERADOR grava a OP como PREVISTA e reserva os lotes; nada de estoque', async () => {
  const { api, g, avisos } = tela('op');
  const op = opFicticia('9902', [lote('99AB400'), lote('99AB401')]);
  op.categoria = 'S1';                                    // editado na prévia
  api.adicionar(op);
  await api.verificar();
  assert.match(g('opPrevia').innerHTML, /Gravar 1 OP\(s\) como previstas/);
  await api.confirmar();
  assert.ok(avisos.some(([t, m]) => t === 'ok' && /OP 9902 gravada/.test(m)), JSON.stringify(avisos));
  const d = await ler('ordens_producao/op-9902');
  assert.equal(d.status, 'prevista'); assert.equal(d.estoque_criado, false); assert.equal(d.origem, 'importada_pdf');
  assert.equal(d.safra_op, '2026/2027');
  assert.deepEqual(d.associacao_inverno, { codigo: 'INV2626', nome: 'Inverno 26/26', cultura: 'Aveia Branca', so_conferencia: true });
  assert.deepEqual(d.lotes, ['99AB400', '99AB401']);
  assert.deepEqual(d.itens.map(i => [i.lote, i.qtd_prevista, i.embalagem_tipo, i.kg_por_embalagem]), [['99AB400', 10, 'BB', 700], ['99AB401', 10, 'BB', 700]]);
  assert.equal(d.categoria, 'S1'); assert.equal(d.lido_do_pdf.categoria, 'S2');
  assert.deepEqual(d.edicoes, [{ campo: 'categoria', de: 'S2', para: 'S1' }]);
  assert.equal(d.importado_por.uid, 'op'); assert.equal(d.documento.sha256, 'h9902');
  assert.ok(d.importado_em && d.importado_em.toDate);
  const r = await ler('ordens_producao_lotes/99AB400');
  assert.deepEqual([r.lote, r.op_id, r.numero_op, r.criado_por.uid], ['99AB400', 'op-9902', '9902', 'op']);
  assert.ok(await ler('ordens_producao_lotes/99AB401'));
  // estoque intacto
  assert.equal(await contar('bags'), 1); assert.equal(await contar('sacaria'), 1);
  assert.deepEqual(await ler('mapa/fisico'), MAPA);
  assert.equal(api.imp().ops.length, 0);                 // saiu da prévia
});

test('a lista mostra a OP como prevista (não é estoque)', async () => {
  const { api, g } = tela('vis');
  await api.listar();
  assert.match(g('opLista').innerHTML, /OP 9902/);
  assert.match(g('opLista').innerHTML, /PREVISTA — não é estoque/);
  assert.match(g('opLista').innerHTML, /99AB400: 10 BB previstos/);
});

test('duplicidades contra o RASTREL: OP, PDF, lote de outra OP, bags, sacaria e mapa', async () => {
  const { api, g } = tela('op');
  const mesmaOP = opFicticia('9902', [lote('99ZZ1')], 'outro');
  const mesmoPdf = opFicticia('9903', [lote('99ZZ2')], 'h9902');
  const lotes = opFicticia('9904', [lote('99AB401'), lote('99BG1'), lote('99SC1'), lote('99MP1'), lote('99OK1')]);
  api.adicionar(mesmaOP, mesmoPdf, lotes);
  await api.verificar();
  const imp = api.imp();
  const d = api.duplicidadesOP(imp.ops, imp.existentes);
  assert.deepEqual(d[0].op, ['OP 9902 já importada no RASTREL (prevista)']);
  assert.deepEqual(d[1].op, ['este PDF já foi importado (OP 9902)']);
  assert.deepEqual(d[2].lotes, [
    ['lote já está na OP 9902 (prevista)'],
    ['já existe no RASTREL: 1 bag(s) (1 aguardando_tag; safra INV2626)'],
    ['já existe na sacaria: pilha em Armazém 2 · B1 · fila 1 (40 SC, em_estoque)'],
    ['já está no mapa físico: Armazém 3 · A3B1 · fila 1 (9BB)'],
    [],
  ]);
  assert.doesNotMatch(g('opPrevia').innerHTML, /confirmarImportarOP\(\)/);  // nenhuma OP inteira pronta: sem botão de gravar
});

test('lote reservado por outro aparelho entre a prévia e a gravação: nada da OP é gravado', async () => {
  const { api, avisos } = tela('op');
  api.adicionar(opFicticia('9905', [lote('99CC1'), lote('99CC2')]));
  await api.verificar();
  // outro aparelho grava a OP 9906 com o lote 99CC2 enquanto esta prévia está aberta
  const outro = tela('adm');
  outro.api.adicionar(opFicticia('9906', [lote('99CC2')]));
  await outro.api.verificar(); await outro.api.confirmar();
  assert.ok(await ler('ordens_producao/op-9906'));
  // a reverificação antes de gravar pega a duplicidade
  await api.confirmar();
  assert.ok(avisos.some(([t, m]) => t === 'err' && /Nenhuma OP pronta/.test(m)), JSON.stringify(avisos));
  assert.equal(await ler('ordens_producao/op-9905'), null);
  assert.equal(await ler('ordens_producao_lotes/99CC1'), null);
});

test('regras: lote já reservado não entra em outra OP, mesmo contornando a tela', async () => {
  const db = env.authenticatedContext('op').firestore();
  const b = db.batch();
  b.set(db.doc('ordens_producao/op-9907'), { numero: '9907', numero_norm: '9907', status: 'prevista', origem: 'importada_pdf', estoque_criado: false,
    lotes: ['99DD1', '99CC2'], itens: [{ lote: '99DD1' }, { lote: '99CC2' }], importado_por: { uid: 'op' } });
  b.set(db.doc('ordens_producao_lotes/99DD1'), { lote: '99DD1', op_id: 'op-9907', numero_op: '9907', criado_por: { uid: 'op' } });
  b.set(db.doc('ordens_producao_lotes/99CC2'), { lote: '99CC2', op_id: 'op-9907', numero_op: '9907', criado_por: { uid: 'op' } });   // já é da OP 9906
  await assert.rejects(b.commit());
  assert.equal(await ler('ordens_producao/op-9907'), null);
  assert.equal(await ler('ordens_producao_lotes/99DD1'), null);
  assert.equal((await ler('ordens_producao_lotes/99CC2')).numero_op, '9906');
});

test('VISUALIZADOR não grava (tela e regras)', async () => {
  const { api, avisos } = tela('vis');
  assert.ok(avisos.some(([t, m]) => t === 'err' && /Somente ADMIN ou OPERADOR importa OP/.test(m)));   // recusou ao abrir
  avisos.length = 0;
  api.adicionar(opFicticia('9908', [lote('99EE1')]));
  await api.verificar();
  await api.confirmar();
  assert.ok(avisos.some(([t, m]) => t === 'err' && /Somente ADMIN ou OPERADOR/.test(m)));
  const db = env.authenticatedContext('vis').firestore();
  await assert.rejects(db.doc('ordens_producao/op-9908').set({ numero_norm: '9908', status: 'prevista', origem: 'importada_pdf', estoque_criado: false, lotes: ['99EE1'], itens: [{}], importado_por: { uid: 'vis' } }));
  assert.equal(await ler('ordens_producao/op-9908'), null);
});

test('regras: OP só nasce prevista, sem estoque, com id do número e autor verdadeiro', async () => {
  const db = env.authenticatedContext('op').firestore();
  const base = { numero: '9909', numero_norm: '9909', status: 'prevista', origem: 'importada_pdf', estoque_criado: false, lotes: ['99FF1'], itens: [{ lote: '99FF1' }], importado_por: { uid: 'op' } };
  const tenta = (id, d) => db.doc('ordens_producao/' + id).set(d);
  await assert.rejects(tenta('op-9909', { ...base, status: 'produzida' }));
  await assert.rejects(tenta('op-9909', { ...base, estoque_criado: true }));
  await assert.rejects(tenta('op-1234', base));                                   // id ≠ número
  await assert.rejects(tenta('op-9909', { ...base, importado_por: { uid: 'adm' } }));
  await assert.rejects(tenta('op-9909', { ...base, qtd_produzida: 10 }));
  await assert.rejects(tenta('op-9909', { ...base, itens: [] }));                 // itens ≠ lotes
  // reserva de lote sem a OP na mesma operação
  await assert.rejects(db.doc('ordens_producao_lotes/99FF1').set({ lote: '99FF1', op_id: 'op-9909', numero_op: '9909', criado_por: { uid: 'op' } }));
  // reserva apontando para OP que não contém o lote
  const b = db.batch();
  b.set(db.doc('ordens_producao/op-9909'), base);
  b.set(db.doc('ordens_producao_lotes/99XX9'), { lote: '99XX9', op_id: 'op-9909', numero_op: '9909', criado_por: { uid: 'op' } });
  await assert.rejects(b.commit());
  assert.equal(await ler('ordens_producao/op-9909'), null);
});

test('regras: ninguém altera nem apaga OP ou reserva (nem ADMIN)', async () => {
  for(const uid of ['op', 'adm']){
    const db = env.authenticatedContext(uid).firestore();
    await assert.rejects(db.doc('ordens_producao/op-9902').update({ status: 'cancelada' }));
    await assert.rejects(db.doc('ordens_producao/op-9902').delete());
    await assert.rejects(db.doc('ordens_producao_lotes/99AB400').update({ op_id: 'op-1' }));
    await assert.rejects(db.doc('ordens_producao_lotes/99AB400').delete());
  }
  assert.equal((await ler('ordens_producao/op-9902')).status, 'prevista');
});

// ---- correções da revisão do PR #82 ----
const reserva = (db, l, op, num, uid = 'op') => db.doc('ordens_producao_lotes/' + encodeURIComponent(l)).set({ lote: l, op_id: op, numero_op: num, criado_por: { uid } });
const opDoc = (num, lotes, uid = 'op') => ({ numero: num, numero_norm: num, status: 'prevista', origem: 'importada_pdf', estoque_criado: false,
  lotes, itens: lotes.map(l => ({ lote: l })), importado_por: { uid } });

test('revisão 1: OP sem as reservas dos lotes é recusada (contornando a tela)', async () => {
  const db = env.authenticatedContext('op').firestore();
  // exatamente o caso da revisão: lote 99CC2 já é da OP 9906; OP nova só com o documento da OP
  await assert.rejects(db.doc('ordens_producao/op-9920').set(opDoc('9920', ['99CC2'])));
  // lote livre, mas sem gravar a reserva junto
  await assert.rejects(db.doc('ordens_producao/op-9920').set(opDoc('9920', ['99GG1'])));
  // reserva de só um dos dois lotes
  const b = db.batch();
  b.set(db.doc('ordens_producao/op-9920'), opDoc('9920', ['99GG1', '99GG2']));
  b.set(db.doc('ordens_producao_lotes/99GG1'), { lote: '99GG1', op_id: 'op-9920', numero_op: '9920', criado_por: { uid: 'op' } });
  await assert.rejects(b.commit());
  // lote repetido dentro da mesma OP
  const b2 = db.batch();
  b2.set(db.doc('ordens_producao/op-9920'), opDoc('9920', ['99GG1', '99GG1']));
  b2.set(db.doc('ordens_producao_lotes/99GG1'), { lote: '99GG1', op_id: 'op-9920', numero_op: '9920', criado_por: { uid: 'op' } });
  await assert.rejects(b2.commit());
  assert.equal(await ler('ordens_producao/op-9920'), null);
  assert.equal((await ler('ordens_producao_lotes/99CC2')).numero_op, '9906');
});

test('revisão 2: reserva com id diferente do lote ou com outro número de OP é recusada', async () => {
  const db = env.authenticatedContext('op').firestore();
  const b = db.batch();                                   // caso da revisão: reserva "falsa" em outro id
  b.set(db.doc('ordens_producao/op-9921'), opDoc('9921', ['99CC2']));
  b.set(db.doc('ordens_producao_lotes/qualquer'), { lote: '99CC2', op_id: 'op-9921', numero_op: '9921', criado_por: { uid: 'op' } });
  await assert.rejects(b.commit());
  const b2 = db.batch();                                  // número da OP na reserva diferente do da OP
  b2.set(db.doc('ordens_producao/op-9921'), opDoc('9921', ['99HH1']));
  b2.set(db.doc('ordens_producao_lotes/99HH1'), { lote: '99HH1', op_id: 'op-9921', numero_op: '1234', criado_por: { uid: 'op' } });
  await assert.rejects(b2.commit());
  assert.equal(await ler('ordens_producao/op-9921'), null);
  assert.equal(await ler('ordens_producao_lotes/qualquer'), null);
  // caminho certo passa, inclusive lote com '/' (id codificado como na tela)
  const b3 = db.batch();
  b3.set(db.doc('ordens_producao/op-9921'), opDoc('9921', ['99HH/1']));
  b3.set(db.doc('ordens_producao_lotes/' + encodeURIComponent('99HH/1')), { lote: '99HH/1', op_id: 'op-9921', numero_op: '9921', criado_por: { uid: 'op' } });
  await b3.commit();
  assert.equal((await ler('ordens_producao_lotes/99HH%2F1')).op_id, 'op-9921');
});

test('revisão 3: clique duplo em "Gravar" grava uma vez, sem aviso falso', async () => {
  const { api, avisos } = tela('op');
  api.adicionar(opFicticia('9922', [lote('99II1')]));
  await api.verificar();
  await Promise.all([api.confirmar(), api.confirmar()]);
  assert.ok(avisos.some(([t, m]) => t === 'ok' && /OP 9922 gravada/.test(m)), JSON.stringify(avisos));
  assert.ok(!avisos.some(([t]) => t === 'alert'), JSON.stringify(avisos));
  assert.equal((await ler('ordens_producao/op-9922')).status, 'prevista');
  assert.equal(api.imp().gravando, false);
});

test('revisão 4: durante a gravação a prévia não muda; grava o que foi conferido e não tira outra OP', async () => {
  const { api, g } = tela('op');
  const a = opFicticia('9923', [lote('99JJ1')]), b = opFicticia('9924', [lote('99JJ2', 0)]);   // B tem pendência: fica na prévia
  api.adicionar(a, b);
  await api.verificar();
  const gravando = api.confirmar();
  assert.equal(api.imp().gravando, true);                 // travou antes de qualquer espera
  api.editarLote(0, 0, 'lote', '99JJ9'); api.editarCampo(0, 'cultivar', 'OUTRA'); api.remover(0); api.remover(1);
  assert.equal(api.imp().ops.length, 2);
  await gravando;
  const d = await ler('ordens_producao/op-9923');
  assert.deepEqual(d.lotes, ['99JJ1']); assert.equal(d.cultivar, 'TESTE01');
  assert.equal(await ler('ordens_producao_lotes/99JJ9'), null);
  assert.deepEqual(api.imp().ops.map(o => o.numero), ['9924']);   // só a gravada saiu
  assert.doesNotMatch(g('opPrevia').innerHTML, / disabled/);      // destravou
});

test('revisão 5: lote de OP cancelada continua bloqueado na prévia (reservas são permanentes)', async () => {
  await sem(async db => {
    await db.doc('ordens_producao/op-9700').set({ ...opDoc('9700', ['99ZZ100']), status: 'cancelada', documento: { sha256: 'hc' } });
    await db.doc('ordens_producao_lotes/99ZZ100').set({ lote: '99ZZ100', op_id: 'op-9700', numero_op: '9700' });
  });
  const { api, g } = tela('op');
  api.adicionar(opFicticia('9925', [lote('99ZZ100')]));
  await api.verificar();
  assert.match(g('opPrevia').innerHTML, /lote já está na OP 9700 \(cancelada\)/);
  assert.doesNotMatch(g('opPrevia').innerHTML, /confirmarImportarOP\(\)/);
});

test('revisão 6: até 12 lotes grava pela tela; 13 é bloqueado na prévia e nas regras', async () => {
  const { api, g, avisos } = tela('op');
  api.adicionar(opFicticia('9926', Array.from({ length: 12 }, (_, i) => lote('99KK' + i, 1))));
  api.adicionar(opFicticia('9927', Array.from({ length: 13 }, (_, i) => lote('99KL' + i, 1))));
  await api.verificar();
  assert.match(g('opPrevia').innerHTML, /OP com 13 lotes: o RASTREL grava no máximo 12 lotes por OP/);
  await api.confirmar();
  assert.ok(avisos.some(([t, m]) => t === 'ok' && /OP 9926 gravada/.test(m)), JSON.stringify(avisos));
  assert.equal((await ler('ordens_producao/op-9926')).lotes.length, 12);
  assert.equal(await ler('ordens_producao/op-9927'), null);
  const db = env.authenticatedContext('op').firestore(), b = db.batch(), L = Array.from({ length: 13 }, (_, i) => '99KM' + i);
  b.set(db.doc('ordens_producao/op-9928'), opDoc('9928', L));
  L.forEach(l => b.set(db.doc('ordens_producao_lotes/' + l), { lote: l, op_id: 'op-9928', numero_op: '9928', criado_por: { uid: 'op' } }));
  await assert.rejects(b.commit());
});
