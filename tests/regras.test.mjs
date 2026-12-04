// Testes das regras de acesso (firestore.rules) contra o emulador.
// Rodar: npx firebase-tools emulators:exec --only firestore --project demo-seedmax \
//          --config ../firebase.json "node --test regras.test.mjs"
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, writeBatch, serverTimestamp } from 'firebase/firestore';

let env;
const usuarios = {
  admin:  { name: 'Admin',  email: 'admin@x.com',  role: 'ADMIN',        active: true },
  qual:   { name: 'Qual',   email: 'qual@x.com',   role: 'QUALIDADE',    active: true },
  visu:   { name: 'Visu',   email: 'visu@x.com',   role: 'VISUALIZACAO', active: true },
  tsi:    { name: 'Tsi',    email: 'tsi@x.com',    role: 'TSI',          active: true },
  oper:   { name: 'Oper',   email: 'oper@x.com',   role: 'OPERADOR',     active: true, modulos: { tsi: true } },
  rast:   { name: 'Rast',   email: 'rast@x.com',   role: 'RASTREL',      active: true },
  inativo:{ name: 'Inativo',email: 'ina@x.com',    role: 'ADMIN',        active: false },
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-seedmax',
    firestore: { rules: readFileSync('../firestore.rules', 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, u] of Object.entries(usuarios)) await setDoc(doc(db, 'users', uid), u);
    await setDoc(doc(db, 'qualidade', '_meta'), { versao: 1 });
    await setDoc(doc(db, 'qualidade', 'LOTS__0'), { json: '[]' });
    await setDoc(doc(db, 'lots', 'SOJA2526_X1'), { lote: 'X1' });
    await setDoc(doc(db, 'outra', 'a'), { x: 1 });
  });
});
after(async () => { await env.cleanup(); });

const como = (uid) => uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();

test('sem login: nada pode ser lido nem gravado', async () => {
  const db = como(null);
  await assertFails(getDoc(doc(db, 'qualidade', '_meta')));
  await assertFails(getDocs(collection(db, 'qualidade')));
  await assertFails(getDoc(doc(db, 'users', 'admin')));
  await assertFails(getDoc(doc(db, 'lots', 'SOJA2526_X1')));
  await assertFails(getDoc(doc(db, 'outra', 'a')));
  await assertFails(setDoc(doc(db, 'users', 'novo'), { ...usuarios.admin }));
});

test('logado mas sem cadastro em users: bloqueado', async () => {
  const db = como('desconhecido');
  await assertFails(getDocs(collection(db, 'qualidade')));
  await assertFails(getDoc(doc(db, 'lots', 'SOJA2526_X1')));
  // e não consegue se cadastrar sozinho
  await assertFails(setDoc(doc(db, 'users', 'desconhecido'), { name: 'Eu', email: 'e@x.com', role: 'ADMIN', active: true }));
});

test('conta desativada: bloqueada mesmo sendo ADMIN', async () => {
  const db = como('inativo');
  await assertFails(getDocs(collection(db, 'qualidade')));
  await assertFails(getDoc(doc(db, 'lots', 'SOJA2526_X1')));
  await assertSucceeds(getDoc(doc(db, 'users', 'inativo'))); // só vê o próprio cadastro (para a mensagem)
  await assertFails(updateDoc(doc(db, 'users', 'inativo'), { active: true }));
});

test('perfis da Qualidade leem os dados; ninguém grava pelo navegador', async () => {
  for (const uid of ['admin', 'qual', 'visu']) {
    const db = como(uid);
    await assertSucceeds(getDocs(collection(db, 'qualidade')));
    await assertFails(setDoc(doc(db, 'qualidade', 'LOTS__0'), { json: '[1]' }));
    await assertFails(deleteDoc(doc(db, 'qualidade', '_meta')));
  }
});

test('perfil TSI não lê Qualidade, mas lê a Central de Lotes', async () => {
  const db = como('tsi');
  await assertFails(getDocs(collection(db, 'qualidade')));
  await assertSucceeds(getDoc(doc(db, 'lots', 'SOJA2526_X1')));
  await assertFails(setDoc(doc(db, 'lots', 'SOJA2526_X1'), { lote: 'Y' }));
});

test('usuário comum: lê só o próprio cadastro e não muda o próprio perfil', async () => {
  const db = como('qual');
  await assertSucceeds(getDoc(doc(db, 'users', 'qual')));
  await assertFails(getDoc(doc(db, 'users', 'admin')));
  await assertFails(getDocs(collection(db, 'users')));
  await assertFails(updateDoc(doc(db, 'users', 'qual'), { role: 'ADMIN' }));
});

test('ADMIN gerencia usuários com campos válidos', async () => {
  const db = como('admin');
  await assertSucceeds(getDocs(collection(db, 'users')));
  await assertSucceeds(setDoc(doc(db, 'users', 'novo'), { name: 'Novo', email: 'n@x.com', role: 'VISUALIZACAO', active: true }));
  await assertFails(setDoc(doc(db, 'users', 'novo2'), { name: 'N', email: 'n@x.com', role: 'DONO', active: true }));
  await assertFails(setDoc(doc(db, 'users', 'novo3'), { name: 'N', email: 'n@x.com', role: 'ADMIN', active: 'sim' }));
  await assertFails(setDoc(doc(db, 'users', 'novo4'), { name: 'N', email: 'n@x.com', role: 'ADMIN', active: true, extra: 1 }));
  await assertSucceeds(updateDoc(doc(db, 'users', 'novo'), { active: false }));
  await assertFails(deleteDoc(doc(db, 'users', 'admin'))); // não apaga a si mesmo
  await assertSucceeds(deleteDoc(doc(db, 'users', 'novo')));
});

test('coleções não previstas ficam fechadas até para ADMIN', async () => {
  const db = como('admin');
  await assertFails(getDoc(doc(db, 'outra', 'a')));
  await assertFails(setDoc(doc(db, 'outra', 'b'), { x: 1 }));
});

test('Central de Lotes: leitura por perfil autorizado, ninguém grava ou apaga pelo navegador', async () => {
  for (const uid of ['admin', 'qual', 'visu', 'tsi']) {
    const db = como(uid);
    await assertSucceeds(getDocs(collection(db, 'lots')));
    await assertFails(setDoc(doc(db, 'lots', 'SOJA2526_NOVO'), { lote: 'NOVO' }));
    await assertFails(updateDoc(doc(db, 'lots', 'SOJA2526_X1'), { situacao: 'PRONTO' }));
    await assertFails(deleteDoc(doc(db, 'lots', 'SOJA2526_X1')));
  }
  await assertFails(getDocs(collection(como(null), 'lots')));
  await assertFails(getDocs(collection(como('inativo'), 'lots')));
});

// ---- Identificação complementar da DOSN (qualidade_identificacoes) ----
const ident = (uid, versao, extra = {}) => ({
  lotId: 'INV2626_27AB01', lote: '27AB01', cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2',
  origem: { outrasEspecies: 2, observacao: '1 semente nociva + 1 outra semente' },
  itens: [{ qtd: 1, especie: 'Raphanus raphanistrum', classe: 'nocTolerada', grupoOrigem: 'semente nociva' },
          { qtd: 1, especie: 'Lolium multiflorum', classe: 'outrasEspCult', grupoOrigem: 'outra semente' }],
  versao, atualizadoEm: serverTimestamp(), atualizadoPor: { uid, nome: 'Qual', email: 'qual@x.com' }, ...extra,
});
// grava documento + histórico na mesma operação, como a tela
const gravar = (db, uid, versao, extra, lotId = 'INV2626_27AB01') => {
  const b = writeBatch(db), ref = doc(db, 'qualidade_identificacoes', lotId);
  const d = ident(uid, versao, { lotId, ...extra });
  b.set(ref, d); b.set(doc(collection(ref, 'historico')), d);
  return b.commit();
};

test('identificação da DOSN: QUALIDADE e ADMIN gravam com histórico; versão sobe de 1 em 1', async () => {
  await assertSucceeds(gravar(como('qual'), 'qual', 1));
  await assertFails(gravar(como('qual'), 'qual', 1));          // versão repetida: recusa (sem sobrescrever)
  await assertFails(gravar(como('qual'), 'qual', 3));          // pulo de versão: recusa
  await assertSucceeds(gravar(como('admin'), 'admin', 2));
  await assertSucceeds(getDoc(doc(como('visu'), 'qualidade_identificacoes', 'INV2626_27AB01')));
  await assertSucceeds(getDocs(collection(como('visu'), 'qualidade_identificacoes', 'INV2626_27AB01', 'historico')));
});

test('identificação da DOSN: VISUALIZAÇÃO, TSI, inativo e anônimo não gravam; TSI e anônimo não leem', async () => {
  await assertFails(gravar(como('visu'), 'visu', 1, {}, 'INV2626_27AB02'));
  await assertFails(gravar(como('tsi'), 'tsi', 1, {}, 'INV2626_27AB02'));
  await assertFails(gravar(como('inativo'), 'inativo', 1, {}, 'INV2626_27AB02'));
  await assertFails(gravar(como(null), 'x', 1, {}, 'INV2626_27AB02'));
  await assertFails(getDoc(doc(como('tsi'), 'qualidade_identificacoes', 'INV2626_27AB01')));
  await assertFails(getDoc(doc(como(null), 'qualidade_identificacoes', 'INV2626_27AB01')));
});

test('identificação da DOSN: sem campo de status, sem se passar por outra pessoa, só lotes do Inverno; nada é apagado', async () => {
  const db = como('qual');
  await assertFails(gravar(db, 'qual', 1, { status: 'Reprovado' }, 'INV2626_27AB03'));        // status manual: recusado
  await assertFails(gravar(db, 'admin', 1, {}, 'INV2626_27AB03'));                           // atualizadoPor de outro usuário
  await assertFails(gravar(db, 'qual', 1, { lotId: 'INV2626_OUTRO' }, 'INV2626_27AB03'));    // lotId diferente do documento
  await assertFails(gravar(db, 'qual', 1, {}, 'SOJA2526_X1'));                               // soja: fora
  await assertFails(gravar(db, 'qual', 1, { itens: [] }, 'INV2626_27AB03'));                  // sem itens
  await assertFails(gravar(db, 'qual', 1, { atualizadoEm: new Date(2020, 0, 1) }, 'INV2626_27AB03'));   // hora do servidor
  await assertFails(gravar(db, 'qual', 1, { origem: { outrasEspecies: 2, observacao: 'x', status: 'APROVADO' } }, 'INV2626_27AB03'));
  // histórico avulso (sem o documento principal na mesma transação) e alteração do histórico: recusados
  await assertFails(setDoc(doc(db, 'qualidade_identificacoes', 'INV2626_27AB04', 'historico', 'h1'), ident('qual', 1, { lotId: 'INV2626_27AB04' })));
  await assertFails(deleteDoc(doc(db, 'qualidade_identificacoes', 'INV2626_27AB01')));
  await assertFails(deleteDoc(doc(como('admin'), 'qualidade_identificacoes', 'INV2626_27AB01')));
  const hs = await getDocs(collection(db, 'qualidade_identificacoes', 'INV2626_27AB01', 'historico'));
  await assertFails(updateDoc(hs.docs[0].ref, { versao: 9 }));
  await assertFails(deleteDoc(hs.docs[0].ref));
  // a coleção qualidade/ (resultados do laboratório) continua só de leitura
  await assertFails(setDoc(doc(db, 'qualidade', 'LOTS_INVERNO__0'), { json: '[]' }));
});

// ---- Permissões que estão em produção (perfil OPERADOR e campo modulos): não podem cair ----
test('OPERADOR: lê qualidade/ e lots/, não grava, não lê as identificações da DOSN', async () => {
  const db = como('oper');
  await assertSucceeds(getDoc(doc(db, 'qualidade', 'LOTS__0')));
  await assertSucceeds(getDoc(doc(db, 'lots', 'SOJA2526_X1')));
  await assertSucceeds(getDoc(doc(db, 'users', 'oper')));
  await assertFails(setDoc(doc(db, 'qualidade', 'LOTS__0'), { json: '[]' }));
  await assertFails(setDoc(doc(db, 'lots', 'SOJA2526_X1'), { lote: 'Y' }));
  await assertFails(updateDoc(doc(db, 'users', 'oper'), { role: 'ADMIN' }));
  await assertFails(getDoc(doc(db, 'qualidade_identificacoes', 'INV2626_27AB01')));
  await assertFails(getDoc(doc(db, 'users', 'admin')));
});

test('RASTREL lê lots/ e não lê qualidade/', async () => {
  await assertSucceeds(getDoc(doc(como('rast'), 'lots', 'SOJA2526_X1')));
  await assertFails(getDoc(doc(como('rast'), 'qualidade', 'LOTS__0')));
});

test('cadastro de usuários: ADMIN cadastra OPERADOR e modulos (mapa); recusa perfil desconhecido e modulos inválido', async () => {
  const db = como('admin');
  await assertSucceeds(setDoc(doc(db, 'users', 'op2'), { name: 'Op', email: 'op@x.com', role: 'OPERADOR', active: true, modulos: { rastrel: true } }));
  await assertSucceeds(updateDoc(doc(db, 'users', 'op2'), { modulos: { rastrel: false, tsi: true } }));
  await assertSucceeds(setDoc(doc(db, 'users', 'q2'), { name: 'Q', email: 'q@x.com', role: 'QUALIDADE', active: true }));   // modulos é opcional
  await assertFails(setDoc(doc(db, 'users', 'op3'), { name: 'Op', email: 'op@x.com', role: 'OPERADOR', active: true, modulos: 'tsi' }));
  await assertFails(setDoc(doc(db, 'users', 'op4'), { name: 'X', email: 'x@x.com', role: 'SUPER', active: true }));
  await assertFails(setDoc(doc(db, 'users', 'op5'), { name: 'X', email: 'x@x.com', role: 'OPERADOR', active: true, extra: 1 }));
  await assertFails(setDoc(doc(como('qual'), 'users', 'op6'), { name: 'X', email: 'x@x.com', role: 'OPERADOR', active: true }));
});
