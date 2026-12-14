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

function helperDe(fonte) {
  const ini = fonte.indexOf('function referenciaCultivarCategoria(');
  assert.ok(ini >= 0, 'helper presente');
  const fim = fonte.indexOf('\n}\n', ini) + 3;
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fonte.slice(ini, fim) + '\nthis.f=referenciaCultivarCategoria;', ctx);
  return ctx.f;
}
const refMapa = helperDe(appMapa);
const refMae = helperDe(html);

test('scripts continuam com sintaxe válida e cadastro usa a referência do bloco', () => {
  assert.doesNotThrow(() => new vm.Script(appMapa));
  assert.match(appMapa, /referenciaDoBlocoAtual\(\)/);
  assert.match(appMapa, /novo_lote_cultivar'\)\.value=refBloco\.cultivar/);
  assert.match(appMapa, /referencia:referenciaDoBlocoAtual\(\)/); // sacaria/palete
  assert.match(html, /aplicarReferenciaBlocoNovoLote\(referenciaCultivarCategoria\(/);
  assert.match(html, /ctx\.referencia&&ctx\.referencia\.cultivar/);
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
