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

function helpers() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(trecho('/* RASTREL_FILAS_V1 —', '/* /RASTREL_FILAS_V1 */') +
    '\nthis.f={filasMapa,podeAdicionarFila,marcarNovaFila,MAX_FILAS_BLOCO};', ctx);
  return ctx.f;
}

const pilha = (lote, file, extra = {}) => ({ lote, lotes: [lote], cultivar: 'TITANIUM', qtd: '9BB', file, ...extra });

function mapaFisico() {
  return {
    origem: 'MAPEAMENTO.xlsx',
    armazens: {
      'Armazém 3': [
        { id: 'A3B11', fileira: 0, order: 0, pilhas: [pilha('26S001', 0), pilha('26S002', 0, { obs: 'x' })] },
        { id: 'A3B12', fileira: 0, order: 1, pilhas: [pilha('26S003', 0), pilha('26S004', 1)] },
        { id: 'A3B13', fileira: 0, order: 2, pilhas: [] },
      ],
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
});

test('opção só aparece em bloco de armazém com uma fila', () => {
  const f = helpers();
  const m = mapaFisico().armazens;
  assert.equal(f.podeAdicionarFila(m['Armazém 3'][0]), true);
  assert.equal(f.podeAdicionarFila(m['Armazém 3'][2]), true);
  assert.equal(f.podeAdicionarFila(m['Armazém 3'][1]), false);   // A3B12 já tem duas
  assert.equal(f.podeAdicionarFila({ ...m['Armazém 3'][0], filas: 2 }), false);
  assert.equal(f.podeAdicionarFila(m['Garagem'][0]), false);
});

test('adicionar fila grava só filas:2 no bloco e preserva todo o resto', () => {
  const f = helpers();
  const antes = mapaFisico();
  const depois = mapaFisico();
  f.marcarNovaFila(depois.armazens, 'Armazém 3', 'A3B11');
  assert.equal(depois.armazens['Armazém 3'][0].filas, 2);
  delete depois.armazens['Armazém 3'][0].filas;
  assert.deepEqual(depois, antes);   // lotes, pilhas, quantidades, posições, fora do bloco: iguais
});

test('adicionar fila recusa bloco inexistente, com duas filas ou que não comporta', () => {
  const f = helpers();
  const m = mapaFisico();
  assert.throws(() => f.marcarNovaFila(m.armazens, 'Armazém 3', 'A3B99'), /não encontrado/);
  assert.throws(() => f.marcarNovaFila(m.armazens, 'Armazém 3', 'A3B12'), /já tem duas filas/);
  assert.throws(() => f.marcarNovaFila(m.armazens, 'Garagem', 'GARAGEM'), /não comporta/);
  assert.deepEqual(m, mapaFisico());
});

function rodarAdicionarFila({ confirma, doc }) {
  const gravados = [], alertas = [];
  const ref = { path: 'mapa/fisico' };
  const db = {
    collection: c => ({ doc: d => { assert.equal(c + '/' + d, 'mapa/fisico'); return ref; } }),
    runTransaction: async fn => fn({
      get: async r => { assert.equal(r, ref); return { exists: true, data: () => JSON.parse(JSON.stringify(doc)) }; },
      update: (r, dados) => { assert.equal(r, ref); gravados.push(dados); },
      set: () => { throw new Error('set não deve ser usado'); },
    }),
  };
  const ctx = {
    STATE: { preview: false, cloud: true, db, fisico: doc },
    confirm: () => confirma, alert: m => alertas.push(m), toast: () => {}, closeDrawer: () => {},
    console: { error: () => {} },
    blockLabel: id => id.replace(/^A\d+/, ''),
    dadosFirestore: o => JSON.parse(JSON.stringify(o)),
  };
  vm.createContext(ctx);
  vm.runInContext(trecho('/* RASTREL_FILAS_V1 —', '/* /RASTREL_FILAS_V1 */') +
    trecho('async function adicionarFilaFisica(', 'function editarObs(') +
    '\nthis.adicionarFilaFisica=adicionarFilaFisica;', ctx);
  return ctx.adicionarFilaFisica('A3B11', 'Armazém 3').then(() => ({ gravados, alertas }));
}

test('sem confirmação do usuário nada é gravado', async () => {
  const r = await rodarAdicionarFila({ confirma: false, doc: mapaFisico() });
  assert.deepEqual(r.gravados, []);
});

test('com confirmação grava em mapa/fisico só o campo filas do bloco', async () => {
  const r = await rodarAdicionarFila({ confirma: true, doc: mapaFisico() });
  assert.equal(r.gravados.length, 1);
  assert.deepEqual(Object.keys(r.gravados[0]).sort(), ['armazens', 'atualizado_em_rastrel']);
  const esperado = mapaFisico().armazens;
  esperado['Armazém 3'][0].filas = 2;
  assert.deepEqual(r.gravados[0].armazens, esperado);
});

test('bloco que já tem duas filas: avisa e não grava', async () => {
  const doc = mapaFisico();
  doc.armazens['Armazém 3'][0].filas = 2;
  const r = await rodarAdicionarFila({ confirma: true, doc });
  assert.deepEqual(r.gravados, []);
  assert.match(r.alertas[0], /já tem duas filas/);
});

test('cada fila tem seu próprio + e o lote vai para a fila escolhida', () => {
  assert.match(app, /adicionarLoteFisico\(b\.id,STATE\.wh,f\)/);
  assert.match(app, /async function adicionarLoteFisico\(posicao, armazem, fila\)/);
  assert.match(app, /status:'estoque',file:fila,/);
  assert.match(app, /if\(fila>=filasMapa\(bloco\)\)throw/);
  // o desenho do bloco conta as filas declaradas (fila nova vazia aparece com seu +)
  assert.match(app, /const nf=Math\.max\(1, Number\(b\.filas\)\|\|0,/);
});

test('adicionar fila não escreve em bags, tags NFC nem movimentações', () => {
  const fn = trecho('async function adicionarFilaFisica(', 'function editarObs(');
  assert.doesNotMatch(fn, /collection\('(bags|epcs|movimentacoes)'\)|doc\('estado'\)|persist\(/);
});

// Desenho do bloco com um DOM mínimo: confere as colunas FILA e o + de cada uma.
function desenharBloco(b) {
  const chamadas = [];
  const no = (tag, cls, h) => ({ tag, className: cls || '', innerHTML: h == null ? '' : h, style: {}, filhos: [],
    appendChild(c) { this.filhos.push(c); return c; } });
  const ctx = {
    el: no, esc: s => String(s || ''), filterActive: () => false, matchP: () => true,
    statusOf: () => 'estoque', STATUS: { estoque: { cor: '#000' } }, soPlanilha: () => true,
    whLive: () => true, STATE: { wh: 'Armazém 3', preview: false, notas: {} }, notaKey: () => '',
    blockLabel: id => id.replace(/^A\d+/, ''), openBlock: () => {}, showTip: () => {},
    adicionarLoteFisico: (...a) => chamadas.push(a),
  };
  vm.createContext(ctx);
  vm.runInContext(trecho('function blockCard(', 'function renderLegend(') + '\nthis.blockCard=blockCard;', ctx);
  const card = ctx.blockCard(b, 0);
  const files = card.filhos.find(c => c.className === 'files').filhos;
  return { files, chamadas };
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

test('bloco sem filas declaradas continua igual (uma fila, sem rótulo)', () => {
  const { files } = desenharBloco({ id: 'A3B11', pilhas: [pilha('26S001', 0)] });
  assert.equal(files.length, 1);
  assert.equal(files[0].filhos[0].className.startsWith('slot st-'), true);
});
