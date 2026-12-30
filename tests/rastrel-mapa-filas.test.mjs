// RASTREL › Mapa físico: “+ Adicionar fila” (sem navegador).
// Rodar: node --test tests/rastrel-mapa-filas.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');

// O mapa roda dentro de <iframe srcdoc="...">, com o HTML escapado em entidades.
function mapaHtml() {
  const ini = html.indexOf('<iframe title="Mapa de Bags" srcdoc="');
  assert.ok(ini >= 0, 'iframe do mapa');
  const de = html.indexOf('srcdoc="', ini) + 'srcdoc="'.length;
  const ate = html.indexOf('"', de);
  return html.slice(de, ate)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
const mapa = mapaHtml();
const scripts = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const app = scripts.find(s => s.includes('function blockCard('));

function trecho(ini, fim) {
  const a = app.indexOf(ini), b = app.indexOf(fim, a);
  assert.ok(a >= 0 && b > a, 'trecho ' + ini);
  return app.slice(a, b);
}
const HELPERS = () => trecho('/* RASTREL_FILAS_V1 —', '/* /RASTREL_FILAS_V1 */');
const copia = o => JSON.parse(JSON.stringify(o));

function helpers() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(HELPERS() +
    '\nthis.f={filasDeclaradas,filasMapa,totalFilas,marcarNovaFila,filaDoBag};', ctx);
  return ctx.f;
}

const pilha = (lote, file, extra = {}) => ({ lote, lotes: [lote], cultivar: 'TITANIUM', qtd: '9BB', file, ...extra });

function mapaFisico() {
  return {
    origem: 'MAPEAMENTO.xlsx',
    importado_em: '2026-11-24',
    armazens: {
      'Armazém 2': [{ id: 'A2-1', fileira: 0, order: 0, pilhas: [pilha('26S020', 0)] }],
      'Armazém 3': [
        { id: 'A3B11', fileira: 0, order: 0, pilhas: [pilha('26S001', 0), pilha('26S002', 0, { obs: 'x' })] },
        { id: 'A3B12', fileira: 0, order: 1, pilhas: [pilha('26S003', 0), pilha('26S004', 1)] },
        { id: 'A3B13', fileira: 0, order: 2, pilhas: [] },
      ],
      'Armazém 4': [{ id: 'A4B5', fileira: 1, order: 0, pilhas: [pilha('26S030', 0)] }],
      'Garagem': [{ id: 'GARAGEM', fileira: 0, order: 0, pilhas: [pilha('26S009', 0)] }],
    },
    fora_do_bloco: { 'Armazém 3': [pilha('26S010', 0)] },
  };
}

test('script do mapa continua com sintaxe válida', () => {
  assert.ok(app, 'script principal do mapa');
  assert.doesNotThrow(() => new vm.Script(app));
});

test('filas: deduz do campo file das pilhas, como o A3B12, e respeita filas declaradas', () => {
  const f = helpers();
  const m = mapaFisico().armazens['Armazém 3'];
  assert.equal(f.filasMapa(m[0]), 1);
  assert.equal(f.filasMapa(m[1]), 2);                       // A3B12: pilhas com file 0 e 1
  assert.equal(f.filasMapa(m[2]), 1);                       // bloco vazio
  assert.equal(f.filasMapa({ ...m[2], filas: 2 }), 2);      // fila nova ainda vazia
  // bags do NFC (live) desenhados no bloco não contam como fila do mapa
  assert.equal(f.filasMapa({ ...m[0], pilhas: [...m[0].pilhas, pilha('26N1', 1, { live: true })] }), 1);
  assert.equal(f.filasDeclaradas({ 'Armazém 3': { A3B11: 2 } }, 'Armazém 3', 'A3B11'), 2);
  assert.equal(f.filasDeclaradas({ 'Armazém 3': { A3B11: 9 } }, 'Armazém 3', 'A3B11'), 9);   // sem teto
  for (const ruim of ['x', -3, 2.5, Infinity, null]) assert.equal(f.filasDeclaradas({ 'Armazém 3': { A3B11: ruim } }, 'Armazém 3', 'A3B11'), 0);
  assert.equal(f.filasDeclaradas({}, 'Armazém 3', 'A3B11'), 0);
});

test('fila do Excel que ficou vazia continua existindo (nfiles), com o mesmo número', () => {
  const f = helpers();
  const b = { id: 'A3B6', nfiles: 3, pilhas: [pilha('26S001', 0)] };
  assert.equal(f.totalFilas({}, 'Armazém 3', b), 3);
  assert.equal(f.marcarNovaFila({}, { 'Armazém 3': [b] }, 'Armazém 3', 'A3B6')['Armazém 3'].A3B6, 4);
});

test('todo bloco de todo armazém aceita fila nova, inclusive Garagem e bloco vazio', () => {
  const f = helpers();
  const m = mapaFisico().armazens;
  for (const wh of Object.keys(m)) for (const b of m[wh]) {
    const antes = f.totalFilas({}, wh, b);
    assert.equal(f.marcarNovaFila({}, m, wh, b.id)[wh][b.id], antes + 1, wh + ' ' + b.id);
  }
});

test('sem limite: 30 filas seguidas, numeradas em sequência e sem repetir', () => {
  const f = helpers();
  const m = mapaFisico().armazens;
  let decl = {};
  const criadas = [];
  for (let i = 0; i < 30; i++) { decl = f.marcarNovaFila(decl, m, 'Garagem', 'GARAGEM'); criadas.push(decl.Garagem.GARAGEM); }
  assert.deepEqual(criadas, Array.from({ length: 30 }, (_, i) => i + 2));
});

test('adicionar fila só gera mapa/filas e não altera o mapa físico', () => {
  const f = helpers();
  const fis = mapaFisico();
  const decl = { 'Armazém 4': { A4B5: 2 } };
  const novo = f.marcarNovaFila(decl, fis.armazens, 'Armazém 3', 'A3B11');
  assert.deepEqual(copia(novo), { 'Armazém 4': { A4B5: 2 }, 'Armazém 3': { A3B11: 2 } });
  assert.deepEqual(decl, { 'Armazém 4': { A4B5: 2 } });   // entrada não é mutada
  assert.deepEqual(fis, mapaFisico());                      // lotes, pilhas, quantidades, posições: iguais
});

test('adicionar fila recusa bloco inexistente', () => {
  const f = helpers();
  const m = mapaFisico();
  assert.throws(() => f.marcarNovaFila({}, m.armazens, 'Armazém 3', 'A3B99'), /não encontrado/);
  assert.deepEqual(m, mapaFisico());
});

test('fila do bag NFC: só vale no bloco em que foi gravada e se a fila existir', () => {
  const f = helpers();
  const b = { localizacao_atual: 'A3B11', fila_mapa: { bloco: 'A3B11', fila: 3 } };
  assert.equal(f.filaDoBag(b, 3), 2);
  assert.equal(f.filaDoBag(b, 2), 0);                                      // fila não existe
  assert.equal(f.filaDoBag({ ...b, localizacao_atual: 'A3B12' }, 3), 0);    // mudou de bloco por outra tela
  assert.equal(f.filaDoBag({ localizacao_atual: 'A3B11' }, 3), 0);          // bag de antes
});

// ---- Montagem do mapa (fonte Planilha): Excel + bags NFC + filas do RASTREL ----
function montar({ fisico, filasDecl = {}, bags = [] }) {
  const ctx = {
    STATE: { fisico, filasDecl, bags, data: {}, extras: {} },
    ORDEM: ['Armazém 2', 'Armazém 3', 'Armazém 4', 'Garagem'],
  };
  vm.createContext(ctx);
  vm.runInContext(HELPERS() + trecho('/* RASTREL_PENEIRA_PILHA_V1 —', '/* RASTREL_MAPA_ORIENTACAO_V1') + trecho('const SAFRAS_MAPA=', 'function safraP(') +
    trecho('function normLote(', 'function montarTag(') + trecho('function filasMapa(', '\nfunction ') +
    trecho('/* RASTREL_SACARIA_MAPA_V1', '/* /RASTREL_SACARIA_MAPA_V1 */') + '\nthis.montarPlanilha=montarPlanilha;', ctx);
  ctx.montarPlanilha();
  return ctx.STATE.data;
}
const bag = (lote, loc, i) => ({ id: lote + i, lote, epc: 'E' + lote + i, status: 'em_estoque', localizacao_atual: loc, cultivar_nome: 'S — NEO', slot_posicao: i });
const filasNaTela = b => Math.max(1, Number(b.filas) || 0, ...b.pilhas.map(p => (p.file || 0) + 1));

test('bags NFC ficam dentro das filas do bloco: A3B12 continua com 2 filas, sem Fila 3', () => {
  const data = montar({ fisico: mapaFisico(), bags: [bag('26N100', 'A3B12', 0), bag('26N100', 'A3B12', 1)] });
  const b12 = data['Armazém 3'].find(b => b.id === 'A3B12');
  assert.equal(filasNaTela(b12), 2);
  const nfc = b12.pilhas.filter(p => p.live);
  assert.equal(nfc.length, 1);
  assert.equal(nfc[0].qtd, '2BB');
  assert.equal(nfc[0].file, 0);
  // pilhas do Excel na mesma fila e ordem de antes
  assert.deepEqual(copia(b12.pilhas.filter(p => !p.live).map(p => [p.lote, p.file])), [['26S003', 0], ['26S004', 1]]);
});

test('bags NFC em bloco com Fila 2 criada no RASTREL: continua com 2 filas', () => {
  const data = montar({ fisico: mapaFisico(), filasDecl: { 'Armazém 3': { A3B11: 2 } }, bags: [bag('26N200', 'A3B11', 0)] });
  const b11 = data['Armazém 3'].find(b => b.id === 'A3B11');
  assert.equal(filasNaTela(b11), 2);
  assert.equal(b11.pilhas.find(p => p.live).file, 0);
});

test('bag NFC movido para a Fila 3 aparece na Fila 3; os demais continuam na Fila 1', () => {
  const novo = { ...bag('26N210', 'A3B11', 0), fila_mapa: { bloco: 'A3B11', fila: 3 } };
  const data = montar({ fisico: mapaFisico(), filasDecl: { 'Armazém 3': { A3B11: 3 } }, bags: [novo, bag('26N211', 'A3B11', 1)] });
  const b11 = data['Armazém 3'].find(b => b.id === 'A3B11');
  assert.equal(filasNaTela(b11), 3);
  assert.deepEqual(copia(b11.pilhas.filter(p => p.live).map(p => [p.lote, p.file])), [['26N211', 0], ['26N210', 2]]);
});

test('pilha do Excel oculta (lote com TAG) não muda a numeração das filas', () => {
  const fisico = mapaFisico();   // A3B12: 26S004 na Fila 2, agora com TAG em outro bloco
  const data = montar({ fisico, bags: [bag('26S004', 'A3B13', 0)] });
  assert.equal(filasNaTela(data['Armazém 3'].find(b => b.id === 'A3B12')), 2);
});

test('bags NFC em bloco de uma fila não criam coluna extra', () => {
  const data = montar({ fisico: mapaFisico(), bags: [bag('26N300', 'A4B5', 0)] });
  const b = data['Armazém 4'].find(x => x.id === 'A4B5');
  assert.equal(filasNaTela(b), 1);
  assert.equal(b.pilhas.length, 2);
});

test('Fila 2 criada continua existindo depois de reimportar o mapa pelo Excel', () => {
  const filasDecl = { 'Armazém 3': { A3B11: 2, A3B13: 2 } };
  // reimportação: mapa/fisico é regravado do zero (sem nenhum campo de fila), mapa/filas não é tocado
  const reimportado = mapaFisico();
  reimportado.importado_em = '2026-12-10';
  reimportado.armazens['Armazém 3'][0].pilhas.push(pilha('26S099', 0));
  const data = montar({ fisico: reimportado, filasDecl });
  const blocos = data['Armazém 3'];
  assert.equal(filasNaTela(blocos.find(b => b.id === 'A3B11')), 2);
  assert.equal(filasNaTela(blocos.find(b => b.id === 'A3B13')), 2);
  assert.equal(filasNaTela(blocos.find(b => b.id === 'A3B12')), 2);
  assert.deepEqual(copia(blocos.find(b => b.id === 'A3B11').pilhas.map(p => p.lote)), ['26S001', '26S002', '26S099']);
});

// ---- Gravação no Firebase (Firestore falso) ----
function firestoreFalso(docs) {
  const gravados = [];
  const ref = k => ({ k });
  const db = {
    collection: c => ({ doc: d => ref(c + '/' + d) }),
    runTransaction: async fn => {
      const pend = [];
      await fn({
        get: async r => ({ exists: r.k in docs, data: () => copia(docs[r.k]) }),
        update: (r, v) => pend.push(['update', r.k, copia(v)]),
        set: (r, v, o) => pend.push(['set', r.k, copia(v), o]),
      });
      pend.forEach(([op, k, v]) => { docs[k] = op === 'set' ? v : { ...docs[k], ...v }; gravados.push([op, k]); });
    },
  };
  return { db, gravados };
}

function rodarAdicionarFila({ confirma, docs, posicao = 'A3B11', armazem = 'Armazém 3', filasDecl = (docs['mapa/filas'] || {}).blocos || {} }) {
  const alertas = [];
  const { db, gravados } = firestoreFalso(docs);
  const ctx = {
    STATE: { preview: false, cloud: true, db, filasDecl, fisico: docs['mapa/fisico'] },
    confirm: () => confirma, alert: m => alertas.push(m), toast: () => {}, closeDrawer: () => {},
    console: { error: () => {} },
    blockLabel: id => id.replace(/^A\d+/, ''),
    dadosFirestore: o => copia(o),
  };
  vm.createContext(ctx);
  vm.runInContext(HELPERS() + trecho('async function adicionarFilaFisica(', 'function editarObs(') +
    '\nthis.adicionarFilaFisica=adicionarFilaFisica;', ctx);
  return ctx.adicionarFilaFisica(posicao, armazem).then(() => ({ gravados, alertas, docs }));
}
const docsIniciais = () => ({
  'mapa/fisico': mapaFisico(),
  'mapa/estado': { movs: [{ id: 'm1', lote: '26S001' }], notas: { 'Armazém 3|A3B11|26S001': 'ok' } },
  'bags/b1': { lote: '26N100', epc: 'E1', localizacao_atual: 'A3B11' },
});

test('sem confirmação do usuário nada é gravado', async () => {
  const r = await rodarAdicionarFila({ confirma: false, docs: docsIniciais() });
  assert.deepEqual(r.gravados, []);
  assert.deepEqual(r.docs, docsIniciais());
});

test('com confirmação grava só mapa/filas; mapa físico, histórico e bags intactos', async () => {
  const r = await rodarAdicionarFila({ confirma: true, docs: docsIniciais() });
  assert.deepEqual(r.gravados, [['set', 'mapa/filas']]);
  assert.deepEqual(r.docs['mapa/filas'].blocos, { 'Armazém 3': { A3B11: 2 } });
  const { ['mapa/filas']: _novo, ...resto } = r.docs;
  assert.deepEqual(resto, docsIniciais());
});

test('segunda fila em outro armazém preserva as filas já criadas', async () => {
  const docs = docsIniciais();
  docs['mapa/filas'] = { blocos: { 'Armazém 3': { A3B11: 2 } } };
  const r = await rodarAdicionarFila({ confirma: true, docs, posicao: 'A4B5', armazem: 'Armazém 4' });
  assert.deepEqual(r.docs['mapa/filas'].blocos, { 'Armazém 3': { A3B11: 2 }, 'Armazém 4': { A4B5: 2 } });
});

test('terceira fila: grava 3 e preserva o resto', async () => {
  const docs = docsIniciais();
  docs['mapa/filas'] = { blocos: { 'Armazém 3': { A3B11: 2 } } };
  const r = await rodarAdicionarFila({ confirma: true, docs });
  assert.deepEqual(r.gravados, [['set', 'mapa/filas']]);
  assert.deepEqual(r.docs['mapa/filas'].blocos, { 'Armazém 3': { A3B11: 3 } });
});

test('clique duplo ou outro aparelho: fila já criada no Firebase não vira duas', async () => {
  const docs = docsIniciais();
  docs['mapa/filas'] = { blocos: { 'Armazém 3': { A3B11: 2 } } };
  const r = await rodarAdicionarFila({ confirma: true, docs, filasDecl: {} });   // tela ainda mostra 1 fila
  assert.deepEqual(r.gravados, []);
  assert.match(r.alertas[0], /agora tem 2 fila/);
});

test('Garagem também recebe fila nova', async () => {
  const r = await rodarAdicionarFila({ confirma: true, docs: docsIniciais(), posicao: 'GARAGEM', armazem: 'Garagem' });
  assert.deepEqual(r.docs['mapa/filas'].blocos, { Garagem: { GARAGEM: 2 } });
});

test('cada fila tem seu próprio + e o lote vai para a fila escolhida', () => {
  assert.match(app, /adicionarLoteFisico\(b\.id,STATE\.wh,f\)/);
  assert.match(app, /async function adicionarLoteFisico\(posicao, armazem, fila\)/);
  // + da fila: filaDestino nasce na fila clicada (e cultivar/categoria vêm dela)
  assert.match(app, /let filaDestino=filaExplicita\?fila:0;/);
  assert.match(app, /status:'estoque',file:filaDestino,/);
  // a fila precisa existir: confere mapa/filas dentro da mesma transação
  const fn = trecho('async function adicionarLoteFisico(', 'async function adicionarFilaFisica(');
  assert.match(fn, /tx\.get\(STATE\.db\.collection\('mapa'\)\.doc\('filas'\)\)/);
  assert.match(fn, /if\(filaDestino>=totalFilas\(decl,armazem,bloco\)\)throw/);
});

test('mapa escuta mapa/filas e aplica as filas no mapa montado', () => {
  assert.match(app, /collection\('mapa'\)\.doc\('filas'\)\.onSnapshot\(/);
  assert.match(trecho('function montarPlanilha(', 'function montarTag('), /totalFilas\(STATE\.filasDecl,wh,bl\)/);
});

test('adicionar fila não escreve em bags, tags NFC, movimentações nem mapa/fisico', () => {
  const fn = trecho('async function adicionarFilaFisica(', 'function editarObs(');
  assert.doesNotMatch(fn, /collection\('(bags|epcs|movimentacoes)'\)|doc\('estado'\)|persist\(|tx\.update\(fisicoRef/);
});

// Desenho do bloco com um DOM mínimo: confere as colunas FILA e o + de cada uma.
function desenharBloco(b, lado = 0) {
  const chamadas = [];
  const no = (tag, cls, h) => ({ tag, className: cls || '', innerHTML: h == null ? '' : h, style: {}, filhos: [],
    get children() { return this.filhos; },
    appendChild(c) { this.filhos.push(c); return c; },
    insertBefore(c, ref) { const i = ref ? this.filhos.indexOf(ref) : -1;
      if (i >= 0) this.filhos.splice(i, 0, c); else this.filhos.push(c); return c; } });
  const ctx = {
    el: no, esc: s => String(s || ''), filterActive: () => false, matchP: () => true,
    statusOf: () => 'estoque', STATUS: { estoque: { cor: '#000' } }, soPlanilha: () => true,
    whLive: () => true, STATE: { wh: 'Armazém 3', preview: false, notas: {} }, notaKey: () => '',
    blockLabel: id => id.replace(/^A\d+/, ''), openBlock: () => {}, showTip: () => {},
    adicionarLoteFisico: (...a) => chamadas.push(a),
  };
  vm.createContext(ctx);
  vm.runInContext(HELPERS() + trecho('/* RASTREL_MAPA_ORIENTACAO_V1', '/* /RASTREL_MAPA_ORIENTACAO_V1 */') + '\n' +
    trecho('/* RASTREL_IDENT_V1', '/* /RASTREL_IDENT_V1 */') + '\n' +
    trecho('function blockCard(', 'function renderLegend(') + '\nthis.blockCard=blockCard;', ctx);
  const card = ctx.blockCard(b, lado);
  const files = card.filhos.find(c => c.className === 'files').filhos;
  return { card, files, chamadas };
}

test('bloco com fila nova vazia mostra Fila 1 e Fila 2, cada uma com seu +', () => {
  const b = { id: 'A3B11', filas: 2, pilhas: [pilha('26S001', 0), pilha('26S002', 0)] };
  const { files, chamadas } = desenharBloco(b);
  assert.equal(files.length, 2);
  files.forEach((f, i) => {
    assert.equal(f.filhos[0].innerHTML, 'FILA ' + (i + 1));
    const mais = f.filhos.at(-1);
    assert.equal(mais.innerHTML, '+');
    mais.onclick();
  });
  assert.equal(files[0].filhos.filter(c => c.className.startsWith('slot st-')).length, 2); // lotes ficam na Fila 1
  assert.equal(files[1].filhos.filter(c => c.className.startsWith('slot st-')).length, 0);
  assert.deepEqual(chamadas.map(c => c[2]), [0, 1]);
});

test('bloco com 6 filas: Fila 1 a Fila 6, uma vez cada', () => {
  const { files, card } = desenharBloco({ id: 'A3B11', filas: 6, pilhas: [pilha('26S001', 0)] });
  assert.deepEqual(files.map(f => f.filhos[0].innerHTML), [1, 2, 3, 4, 5, 6].map(n => 'FILA ' + n));
  assert.match(card.style.maxWidth, /^min\(100%,/);
});

test('botão + Adicionar fila sem restrição de armazém nem de quantidade', () => {
  assert.doesNotMatch(app, /MAX_FILAS_BLOCO|ARMAZENS_COM_FILAS|podeAdicionarFila/);
  assert.match(trecho('function renderDrawer(', 'function dadosFirestore('), /'\+ Adicionar fila'/);
});

test('bloco sem filas declaradas continua igual (uma fila, sem rótulo)', () => {
  const { files } = desenharBloco({ id: 'A3B11', pilhas: [pilha('26S001', 0)] });
  assert.equal(files.length, 1);
  assert.equal(files[0].filhos[0].className.startsWith('slot st-'), true);
});

// Frente/fundo: pilhas vêm ordenadas fundo -> frente. Lado de cima desenha
// fundo no topo e frente embaixo (junto ao corredor); o outro lado inverte
// o desenho, frente no topo e fundo embaixo. Só o desenho muda.
function ordemDesenhada(b, lado) {
  const { card, files } = desenharBloco(b, lado);
  const faces = card.filhos.filter(c => c.className.startsWith('rface')).map(c => c.innerHTML);
  const slots = files[0].filhos.filter(c => c.className.startsWith('slot'));
  return { faces, ordem: slots.map(c => c.innerHTML === '+' ? '+' : c.innerHTML) };
}

test('lado de cima: FUNDO no topo, pilhas fundo->frente, FRENTE embaixo', () => {
  const b = { id: 'A3B11', pilhas: [pilha('FUNDO1', 0), pilha('MEIO1', 0), pilha('FRENTE1', 0)] };
  const { faces, ordem } = ordemDesenhada(b, 0);
  assert.deepEqual(faces, ['FUNDO', 'FRENTE']);
  assert.match(ordem[0], /FUNDO1/);
  assert.match(ordem[2], /FRENTE1/);
  assert.equal(ordem.at(-1), '+'); // + na ponta da frente
});

test('outro lado: FRENTE no topo, pilhas frente->fundo, FUNDO embaixo', () => {
  const b = { id: 'A3B10', pilhas: [pilha('FUNDO1', 0), pilha('MEIO1', 0), pilha('FRENTE1', 0)] };
  const { faces, ordem } = ordemDesenhada(b, 1);
  assert.deepEqual(faces, ['FRENTE', 'FUNDO']);
  assert.equal(ordem[0], '+'); // + na ponta da frente (topo)
  assert.match(ordem[1], /FRENTE1/);
  assert.match(ordem.at(-1), /FUNDO1/);
  // dados não mudam: a lista original continua fundo -> frente
  assert.deepEqual(b.pilhas.map(p => p.lote), ['FUNDO1', 'MEIO1', 'FRENTE1']);
});
