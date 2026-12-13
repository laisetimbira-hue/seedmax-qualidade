// Regras do RASTREL (integracao/rastrel.rules) contra o emulador.
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, collection, getDocs, getDoc, addDoc, runTransaction, writeBatch, serverTimestamp } from 'firebase/firestore';

let env;
const U = {
  adm: { name: 'Adm', email: 'a@x', role: 'ADMIN', active: true },
  op:  { name: 'Op',  email: 'o@x', role: 'OPERADOR', active: true },
  vis: { name: 'Vis', email: 'v@x', role: 'VISUALIZADOR', active: true },
  ina: { name: 'Ina', email: 'i@x', role: 'OPERADOR', active: false },
};
const ev = (x = {}) => { const o = { bag_id: 'b1', numero_bag: '26S481G-01', tipo_evento: 'entrada_armazem', operador: 'Op', dispositivo: 'App', criado_em: serverTimestamp(), ...x }; for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rastrel', firestore: { rules: readFileSync('../integracao/rastrel.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const [uid, u] of Object.entries(U)) await setDoc(doc(db, 'users', uid), u);
    await setDoc(doc(db, 'bags', 'b1'), { lote: '26S481G', numero_bag: '26S481G-01', status: 'aguardando_tag', epc: null });
    await setDoc(doc(db, 'bags', 'b2'), { lote: '26S481G', numero_bag: '26S481G-02', status: 'em_estoque', epc: 'E1' });
    await setDoc(doc(db, 'epcs', 'E1'), { epc: 'E1', bag_id: 'b2', numero_bag: '26S481G-02' });
    await setDoc(doc(db, 'movimentacoes', 'm1'), { tipo_evento: 'vinculacao', operador: 'X' });
    await setDoc(doc(db, 'pedidos_carga', 'oc1'), { numero_pedido: '10', status: 'aguardando' });
    await setDoc(doc(db, 'pedidos_carga', 'oc1', 'itens', 'b2'), { bag_id: 'b2' });
    await setDoc(doc(db, 'mapa', 'estado'), { a2: [] });
  });
});
after(async () => { await env.cleanup(); });
const db = (uid) => uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();

test('sem login, não autorizado ou active=false: bloqueados', async () => {
  for (const uid of [null, 'estranho', 'ina']) {
    await assertFails(getDocs(collection(db(uid), 'bags')));
    await assertFails(updateDoc(doc(db(uid), 'bags', 'b1'), { status: 'expedido' }));
  }
  await assertFails(setDoc(doc(db('estranho'), 'users', 'estranho'), { name: 'E', email: 'e', role: 'ADMIN', active: true }));
});
test('VISUALIZADOR: consulta tudo, não altera', async () => {
  const d = db('vis');
  for (const c of ['bags', 'epcs', 'movimentacoes', 'pedidos_carga', 'mapa']) await assertSucceeds(getDocs(collection(d, c)));
  await assertFails(addDoc(collection(d, 'bags'), { lote: '26S1A' }));
  await assertFails(setDoc(doc(d, 'mapa', 'estado'), { a2: [1] }));
  await assertFails(setDoc(doc(d, 'mapa', 'filas'), { blocos: { 'Armazém 3': { A3B11: 2 } } }));
  await assertFails(addDoc(collection(d, 'movimentacoes'), ev()));
});
test('OPERADOR: criar bags, vincular e substituir tag, movimentar, conferir e expedir carga', async () => {
  const d = db('op');
  await assertSucceeds(addDoc(collection(d, 'bags'), { lote: '26S999A', numero_bag: '26S999A-01', status: 'aguardando_tag', criado_em: serverTimestamp() }));
  await assertSucceeds(runTransaction(d, async (tx) => {
    await tx.get(doc(d, 'epcs', 'E2'));
    tx.set(doc(d, 'epcs', 'E2'), { epc: 'E2', bag_id: 'b1', numero_bag: '26S481G-01', vinculado_em: serverTimestamp() });
    tx.update(doc(d, 'bags', 'b1'), { epc: 'E2', status: 'em_estoque' });
  }));
  await assertSucceeds(addDoc(collection(d, 'movimentacoes'), ev({ tipo_evento: 'vinculacao' })));
  await assertSucceeds(runTransaction(d, async (tx) => {
    tx.set(doc(d, 'epcs', 'E3'), { epc: 'E3', bag_id: 'b2', numero_bag: '26S481G-02' });
    tx.set(doc(d, 'epcs', 'E1'), { epc: 'E1', bag_id: 'b2', status: 'substituido', substituido_por: 'E3' }, { merge: true });
    tx.update(doc(d, 'bags', 'b2'), { epc: 'E3', epc_anterior: 'E1' });
  }));
  await assertSucceeds(addDoc(collection(d, 'pedidos_carga'), { numero_pedido: '11', status: 'aguardando' }));
  await assertSucceeds(setDoc(doc(d, 'pedidos_carga', 'oc1', 'itens', 'b1'), { bag_id: 'b1', lote: '26S481G' }));
  await assertSucceeds(updateDoc(doc(d, 'pedidos_carga', 'oc1'), { status: 'expedido' }));
  // expedição grava a marca da carga (regra de 09/12/2026: só a partir de em_estoque)
  await assertSucceeds(updateDoc(doc(d, 'bags', 'b2'), { status: 'expedido', localizacao_atual: '', expedicao: { pedido_id: 'oc1', numero_pedido: '10', em: serverTimestamp() } }));
  await assertSucceeds(setDoc(doc(d, 'mapa', 'estado'), { a2: [1], garagem: [], movs: [], notas: {}, updatedAt: 1 }));
  await assertSucceeds(setDoc(doc(d, 'mapa', 'filas'), { blocos: { 'Armazém 3': { A3B11: 2 } }, atualizado_em_rastrel: 'x' }));
  await assertSucceeds(getDoc(doc(db('vis'), 'mapa', 'filas')));
});
test('histórico: só registros novos, com operador e data; antigos intocáveis', async () => {
  const d = db('op');
  await assertFails(addDoc(collection(d, 'movimentacoes'), ev({ operador: undefined })));
  await assertFails(addDoc(collection(d, 'movimentacoes'), ev({ criado_em: undefined })));
  await assertFails(updateDoc(doc(d, 'movimentacoes', 'm1'), { tipo_evento: 'x' }));
  await assertFails(deleteDoc(doc(d, 'movimentacoes', 'm1')));
  await assertFails(updateDoc(doc(d, 'pedidos_carga', 'oc1', 'itens', 'b2'), { bag_id: 'x' }));
});
test('"Apagar todos os dados" bloqueado para OPERADOR (camada do banco)', async () => {
  const d = db('op');
  const b = writeBatch(d);
  b.delete(doc(d, 'bags', 'b1')); b.delete(doc(d, 'movimentacoes', 'm1')); b.delete(doc(d, 'pedidos_carga', 'oc1'));
  await assertFails(b.commit());
  await assertFails(deleteDoc(doc(d, 'bags', 'b1')));
  await assertFails(deleteDoc(doc(d, 'pedidos_carga', 'oc1', 'itens', 'b2')));
  await assertFails(deleteDoc(doc(d, 'epcs', 'E1')));
  await assertFails(setDoc(doc(d, 'epcs', 'E9'), { epc: 'OUTRO' }));
  await assertFails(updateDoc(doc(d, 'users', 'op'), { role: 'ADMIN' }));
});
test('ADMIN: trabalha normalmente e pode apagar e gerenciar usuários', async () => {
  const d = db('adm');
  await assertSucceeds(addDoc(collection(d, 'movimentacoes'), ev({ operador: 'Adm' })));
  await assertSucceeds(getDocs(collection(d, 'users')));
  await assertSucceeds(setDoc(doc(d, 'users', 'novo'), { name: 'N', email: 'n@x', role: 'OPERADOR', active: true }));
  const b = writeBatch(d);
  b.delete(doc(d, 'movimentacoes', 'm1')); b.delete(doc(d, 'pedidos_carga', 'oc1', 'itens', 'b2'));
  await assertSucceeds(b.commit());
  await assertFails(setDoc(doc(d, 'outra', 'x'), { a: 1 }));
});

// Estorno de saída NFC (09/12/2026): só ADMIN, também na camada do banco.
const semRegras = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore()));
async function prepararEstorno() {
  await semRegras(async (d) => {
    await setDoc(doc(d, 'bags', 'ex1'), { lote: '26EST1', numero_bag: '26EST1-01', status: 'expedido', epc: 'EX1', localizacao_atual: 'A1B1' });
    await setDoc(doc(d, 'bags', 'in1'), { lote: '26EST1', numero_bag: '26EST1-02', status: 'industria', epc: 'IN1', localizacao_atual: 'A1B2' });
    await setDoc(doc(d, 'bags', 'es1'), { lote: '26EST1', numero_bag: '26EST1-03', status: 'em_estoque', epc: 'ES1', localizacao_atual: 'A1B3' });
    await setDoc(doc(d, 'pedidos_carga', 'ocx'), { numero_pedido: '90', status: 'expedido' });
    await setDoc(doc(d, 'pedidos_carga', 'ocz'), { numero_pedido: '91', status: 'estornado' });
  });
}
const estorno = (x = {}) => ev({ bag_id: 'ex1', tipo_evento: 'estorno_expedicao', estorno_de: ['s1'], motivo: 'm', ...x });

test('estorno de saída NFC: OPERADOR é barrado pelas regras (bag, movimentação e carga)', async () => {
  await prepararEstorno();
  const d = db('op');
  // bag expedido ou na indústria não volta ao estoque pelo OPERADOR
  await assertFails(updateDoc(doc(d, 'bags', 'ex1'), { status: 'em_estoque' }));
  await assertFails(updateDoc(doc(d, 'bags', 'in1'), { status: 'em_estoque' }));
  await assertFails(updateDoc(doc(d, 'bags', 'ex1'), { status: 'industria' }));
  await assertFails(updateDoc(doc(d, 'bags', 'in1'), { status: 'expedido' }));
  await assertFails(setDoc(doc(d, 'bags', 'ex1'), { lote: '26EST1', status: 'em_estoque', epc: 'EX1' }));
  // nem grava registro de estorno no bag
  await assertFails(updateDoc(doc(d, 'bags', 'es1'), { ultimo_estorno: { motivo: 'x' } }));
  await assertFails(addDoc(collection(d, 'bags'), { lote: '26EST1', status: 'em_estoque', ultimo_estorno: { motivo: 'x' } }));
  // nem cria movimentação de estorno
  await assertFails(addDoc(collection(d, 'movimentacoes'), estorno()));
  await assertFails(addDoc(collection(d, 'movimentacoes'), estorno({ tipo_evento: 'estorno_industria', bag_id: 'in1' })));
  // nem mexe nos estornos da carga
  await assertFails(updateDoc(doc(d, 'pedidos_carga', 'ocx'), { status: 'estornado' }));
  await assertFails(updateDoc(doc(d, 'pedidos_carga', 'ocx'), { estornos: [{ bag_ids: ['ex1'] }] }));
  await assertFails(updateDoc(doc(d, 'pedidos_carga', 'ocx'), { bags_estornados: 1 }));
  await assertFails(updateDoc(doc(d, 'pedidos_carga', 'ocz'), { status: 'expedido' }));
  await assertFails(addDoc(collection(d, 'pedidos_carga'), { numero_pedido: '92', status: 'estornado' }));
  await assertFails(addDoc(collection(d, 'pedidos_carga'), { numero_pedido: '93', status: 'aguardando', estornos: [] }));
  // a transação inteira do estorno também falha
  await assertFails(runTransaction(d, async (tx) => {
    await tx.get(doc(d, 'bags', 'ex1'));
    tx.update(doc(d, 'bags', 'ex1'), { status: 'em_estoque', ultimo_estorno: { motivo: 'm' } });
    tx.set(doc(collection(d, 'movimentacoes')), estorno());
    tx.update(doc(d, 'pedidos_carga', 'ocx'), { estornos: [{ bag_ids: ['ex1'] }], bags_estornados: 1, status: 'estornado' });
  }));
  await semRegras(async (a) => {
    const b = (await getDoc(doc(a, 'bags', 'ex1'))).data();
    if (b.status !== 'expedido' || b.ultimo_estorno) throw new Error('bag mudou');
  });
});

test('estorno de saída NFC: OPERADOR continua com as operações de hoje', async () => {
  await prepararEstorno();
  const d = db('op');
  // bag que saiu: posição e troca de tag continuam permitidas (sem mudar o status)
  await assertSucceeds(updateDoc(doc(d, 'bags', 'ex1'), { localizacao_atual: '', slot_posicao: null, atualizado_em: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(d, 'bags', 'in1'), { epc: 'IN2', epc_anterior: 'IN1' }));
  // expedir e mandar para a indústria a partir do estoque
  await assertSucceeds(updateDoc(doc(d, 'bags', 'es1'), { status: 'expedido', expedicao: { pedido_id: 'ocx', numero_pedido: '90', em: serverTimestamp() }, atualizado_em: serverTimestamp() }));
  await semRegras((a) => updateDoc(doc(a, 'bags', 'es1'), { status: 'em_estoque' }));
  await assertSucceeds(updateDoc(doc(d, 'bags', 'es1'), { status: 'industria', saida_industria: { destino: 'X' } }));
  // movimentações normais
  for (const t of ['saida_expedicao', 'saida_industria', 'movimentacao_interna', 'conferencia_carga', 'substituicao_tag'])
    await assertSucceeds(addDoc(collection(d, 'movimentacoes'), ev({ tipo_evento: t })));
  // carga: criar, conferir, expedir, ajustar, cancelar, extras
  await assertSucceeds(addDoc(collection(d, 'pedidos_carga'), { numero_pedido: '94', status: 'aguardando', itens_esperados: [] }));
  await assertSucceeds(updateDoc(doc(d, 'pedidos_carga', 'ocx'), { tempo_carregamento: '10min', assinatura_motorista: 'x' }));
  await assertSucceeds(updateDoc(doc(d, 'pedidos_carga', 'ocx'), { status: 'divergencia' }));
  await assertSucceeds(updateDoc(doc(d, 'pedidos_carga', 'ocx'), { status: 'cancelado' }));
});

test('estorno de saída NFC: ADMIN estorna (bag, movimentação e carga numa transação)', async () => {
  await prepararEstorno();
  const d = db('adm');
  await assertSucceeds(runTransaction(d, async (tx) => {
    await tx.get(doc(d, 'bags', 'ex1'));
    tx.update(doc(d, 'bags', 'ex1'), { status: 'em_estoque', ultimo_estorno: { motivo: 'm' }, atualizado_em: serverTimestamp() });
    tx.set(doc(collection(d, 'movimentacoes')), estorno({ operador: 'Adm' }));
    tx.update(doc(d, 'pedidos_carga', 'ocx'), { estornos: [{ bag_ids: ['ex1'] }], bags_estornados: 1, status: 'estornado', status_antes_estorno: 'expedido' });
  }));
  await assertSucceeds(updateDoc(doc(d, 'bags', 'in1'), { status: 'em_estoque', ultimo_estorno: { motivo: 'm' } }));
  await assertSucceeds(addDoc(collection(d, 'movimentacoes'), estorno({ tipo_evento: 'estorno_industria', bag_id: 'in1', operador: 'Adm' })));
  // VISUALIZADOR continua sem gravar nada
  await assertFails(updateDoc(doc(db('vis'), 'bags', 'es1'), { status: 'em_estoque' }));
});
test('mapa: só fisico/filas/estado com os campos da tela (13/12/2026)', async () => {
  const d = db('op');
  // As suítes do emulador dividem o mesmo projeto: outra suíte pode ter
  // semeado mapa/fisico com o campo antigo "origem" (como o documento real).
  // Recriar os três documentos deixa o teste independente da ordem.
  await semRegras(async (a) => {
    await setDoc(doc(a, 'mapa', 'estado'), { a2: [], garagem: [], movs: [], notas: {}, updatedAt: 1 });
    await setDoc(doc(a, 'mapa', 'filas'), { blocos: {}, atualizado_em_rastrel: 'x' });
    await setDoc(doc(a, 'mapa', 'fisico'), { origem: 'MAPEAMENTO.xlsx', armazens: {} });
  });
  await assertFails(setDoc(doc(d, 'mapa', 'inventado'), { a2: [] }));
  await assertFails(setDoc(doc(d, 'mapa', 'estado'), { apagado: true }));
  await assertFails(setDoc(doc(d, 'mapa', 'fisico'), { armazens: 'não-mapa' }));
  await assertFails(updateDoc(doc(d, 'mapa', 'filas'), { blocos: [], dono: 'eu' }));
  await assertSucceeds(updateDoc(doc(d, 'mapa', 'estado'), { movs: [], updatedAt: 2 }));
  // Sobrescrever o documento inteiro apagaria o campo antigo "origem": barrado.
  // A tela sempre atualiza só armazens/atualizado_em_rastrel, e isso continua liberado.
  await assertFails(setDoc(doc(d, 'mapa', 'fisico'), { armazens: {}, atualizado_em_rastrel: 'x' }));
  await assertSucceeds(updateDoc(doc(d, 'mapa', 'fisico'), { armazens: {}, atualizado_em_rastrel: 'x' }));
  // Criar do zero (documento ainda não existe) com os campos da tela: liberado.
  await semRegras((a) => deleteDoc(doc(a, 'mapa', 'fisico')));
  await assertSucceeds(setDoc(doc(d, 'mapa', 'fisico'), { armazens: {}, atualizado_em_rastrel: 'x' }));
});
