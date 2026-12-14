// RASTREL › cultivar/categoria do bloco pré-preenchidas no cadastro de lote novo.
// Rodar: node --test tests/rastrel-cultivar-bloco.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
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
const appMapa = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1])
  .find(s => s.includes('function blockCard('));

function trecho(fonte, ini, fim) {
  const a = fonte.indexOf(ini); assert.ok(a >= 0, ini);
  const b = fonte.indexOf(fim, a); assert.ok(b > a, fim);
  return fonte.slice(a, b);
}
function helperDe(fonte) {
  const ini = fonte.indexOf('function combinacoesCultivarCategoria(');
  assert.ok(ini >= 0, 'helper presente');
  const refIni = fonte.indexOf('function referenciaCultivarCategoria(', ini);
  const fim = fonte.indexOf('\n}\n', refIni) + 3;
  const codigo = fonte.slice(ini, fim);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(codigo + '\nthis.f=referenciaCultivarCategoria;this.c=combinacoesCultivarCategoria;', ctx);
  return ctx;
}
const mapaH = helperDe(appMapa), maeH = helperDe(html);
const refMapa = mapaH.f, refMae = maeH.f;
// Fila do bloco: extrai combinacoesDaFilaAtual do mapa com CURRENT controlado.
function combinacoesDaFila(pilhas, fila) {
  const codigo = trecho(appMapa, 'function combinacoesCultivarCategoria(', 'function montarEscolhaCultivar(');
  const ctx = { CURRENT: { pilhas } };
  vm.createContext(ctx);
  vm.runInContext(codigo + '\nthis.r=combinacoesDaFilaAtual(' + fila + ');', ctx);
  return JSON.parse(JSON.stringify(ctx.r));
}

test('scripts continuam com sintaxe válida e cadastro usa a referência do bloco', () => {
  assert.doesNotThrow(() => new vm.Script(appMapa));
  assert.match(appMapa, /referencias:combinacoesDoBlocoAtual\(\)/); // sacaria/palete
  assert.match(appMapa, /filaExplicita\?combinacoesDaFilaAtual\(fila\):combinacoesDoBlocoAtual\(\)/);
  assert.match(appMapa, /filaExplicita\?combinacoesDaFilaAtual\(Number\(fileIdx\)\|\|0\):combinacoesDoBlocoAtual\(\)/);
  assert.match(appMapa, /montarEscolhaCultivar\(combos/);
  assert.match(html, /const combosPosicao=combinacoesCultivarCategoria\(/);
  assert.match(html, /if\(combosPosicao\.length===1\)aplicarReferenciaBlocoNovoLote\(combosPosicao\[0\]\)/);
  assert.match(html, /montarEscolhaNovoLote\(combosPosicao\)/);
  assert.match(html, /refUnica&&refUnica\.cultivar/);
});

for (const [nome, ref] of [['mapa', refMapa], ['página-mãe', refMae]]) {
  test(nome + ': bloco vazio ou sem cultivar/categoria não sugere nada', () => {
    assert.equal(ref([]), null);
    assert.equal(ref(null), null);
    assert.equal(ref([{ lote: '27AB50' }, { cultivar: ' ', categoria: '' }]), null);
  });

  test(nome + ': uma pilha no bloco define cultivar e categoria', () => {
    assert.deepEqual(
      {...ref([{ lote: '27AB50', cultivar: 'IPR ESMERALDA', categoria: 'S1' }])},
      { cultivar: 'IPR ESMERALDA', categoria: 'S1' });
  });

  test(nome + ': par mais frequente vence, contando uma vez por lote', () => {
    const itens = [
      { lote: 'A1', cultivar: 'TITANIUM', categoria: 'S1' },
      { lote: 'A2', cultivar: 'TITANIUM', categoria: 'S1' },
      // 20 bags do mesmo lote divergente não pesam mais que 2 lotes
      ...Array.from({ length: 20 }, () => ({ lote: 'B1', cultivar_nome: 'ZEUS', categoria: 'C1' })),
    ];
    assert.deepEqual({...ref(itens)}, { cultivar: 'TITANIUM', categoria: 'S1' });
  });

  test(nome + ': empate vai para o registro mais recente, depois o primeiro', () => {
    const itens = [
      { lote: 'A1', cultivar: 'TITANIUM', categoria: 'S1', cadastrado_em: 1000 },
      { lote: 'B1', cultivar_nome: 'ZEUS', categoria: 'C1', criado_em: { seconds: 5 } },
    ];
    assert.deepEqual({...ref(itens)}, { cultivar: 'ZEUS', categoria: 'C1' });
    const semData = [
      { lote: 'A1', cultivar: 'TITANIUM', categoria: 'S1' },
      { lote: 'B1', cultivar: 'ZEUS', categoria: 'C1' },
    ];
    assert.deepEqual({...ref(semData)}, { cultivar: 'TITANIUM', categoria: 'S1' });
  });

  test(nome + ': bags NFC usam cultivar_nome e categoria do bag', () => {
    const bags = [
      { lote: '27AB50', cultivar_nome: 'IPR ESMERALDA', categoria: 'S1', status: 'em_estoque' },
      { lote: '27AB51', cultivar_nome: 'IPR ESMERALDA', categoria: 'S1', status: 'aguardando_tag' },
    ];
    assert.deepEqual({...ref(bags)}, { cultivar: 'IPR ESMERALDA', categoria: 'S1' });
  });
}

test('Novo lote: não sobrescreve campo editado pela usuária', () => {
  assert.match(html, /!cult\.dataset\.editado/);
  assert.match(html, /!cat\.dataset\.editado/);
  assert.match(html, /el\.value!==el\.dataset\.autofill/);
});

// Caso real A4B11: fila 1 de soja, fila 2 de trigo.
const pilhasA4B11 = [
  { lote: '26S100A', cultivar: 'ZEUS', categoria: 'S1', file: 0 },
  { lote: '26S101A', cultivar: 'ZEUS', categoria: 'S1', file: 0 },
  { lote: '27AB10', cultivar: 'IPR ESMERALDA', categoria: 'S2', file: 1 },
];

test('A4B11: + na fila do trigo puxa cultivar/categoria do trigo, não da soja', () => {
  assert.deepEqual(combinacoesDaFila(pilhasA4B11, 1),
    [{ cultivar: 'IPR ESMERALDA', categoria: 'S2', n: 1, filas: [1] }]);
  assert.deepEqual(combinacoesDaFila(pilhasA4B11, 0),
    [{ cultivar: 'ZEUS', categoria: 'S1', n: 2, filas: [0] }]);
});

test('A4B11: pelo bloco inteiro há duas combinações para escolher, sem chutar', () => {
  const combos = JSON.parse(JSON.stringify(mapaH.c(pilhasA4B11)));
  assert.equal(combos.length, 2);
  assert.deepEqual(combos.map(c => c.cultivar).sort(), ['IPR ESMERALDA', 'ZEUS']);
  assert.deepEqual(combos.find(c => c.cultivar === 'IPR ESMERALDA').filas, [1]);
});

test('bloco homogêneo: uma combinação só, preenche direto', () => {
  const combos = JSON.parse(JSON.stringify(mapaH.c([
    { lote: 'A1', cultivar: 'ZEUS', categoria: 'S1', file: 0 },
    { lote: 'A2', cultivar: 'ZEUS', categoria: 'S1', file: 1 },
  ])));
  assert.equal(combos.length, 1);
  assert.deepEqual(combos[0].filas, [0, 1]);
});

test('Novo lote: posição com soja e trigo oferece as duas; homogênea preenche', () => {
  const bags = [
    { lote: '26S100A', cultivar_nome: 'ZEUS', categoria: 'S1' },
    { lote: '27AB10', cultivar_nome: 'IPR ESMERALDA', categoria: 'S2' },
  ];
  assert.equal(maeH.c(bags).length, 2);
  assert.equal(maeH.c(bags.slice(0, 1)).length, 1);
});

test('escolha tocável só preenche ao tocar; edição da usuária não é sobrescrita', () => {
  assert.match(appMapa, /b\.onclick=\(\)=>\{[^}]*aoEscolher\(c\)/);
  assert.match(html, /b\.onclick=\(\)=>\{[^}]*aplicarReferenciaBlocoNovoLote\(c,true\)/);
  assert.match(html, /limparAutofillNovoLote\(\);/);
  assert.match(html, /!el\.dataset\.editado&&el\.dataset\.autofill!=null/);
});
