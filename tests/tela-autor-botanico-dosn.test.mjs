// Inverno › DOSN: autor botânico depois do nome científico não leva a Revisão técnica.
// Rodar: node --test tests/tela-autor-botanico-dosn.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ctx = { invBenefEsc: v => String(v == null ? '' : v) };
vm.createContext(ctx);
vm.runInContext(html.slice(html.indexOf('// Resultados laboratoriais do Inverno na mesma linha'), html.indexOf('// -------- LOTES DETALHADOS --------')) +
  '\nthis.f={aveiaObservacao,PADROES_SEMENTES,invStatusQualidade};', ctx);
const { aveiaObservacao, PADROES_SEMENTES, invStatusQualidade } = ctx.f;
const ler = (cultura, txt) => {
  const p = PADROES_SEMENTES[cultura], o = aveiaObservacao(txt, p.obsEspecies, p.classes);
  return JSON.parse(JSON.stringify({ itens: o.itens.map(i => [i.n, i.nome, i.classes]), naoLidos: o.naoLidos, conflitos: o.conflitos }));
};

const NOMES = [
  ['Triticum aestivum', 'L.'], ['Hordeum vulgare', 'L.'], ['Avena fatua', 'L.'], ['Avena sativa', 'L.'], ['Avena strigosa', 'Schreb.'],
  ['Lolium multiflorum', 'Lam.'], ['Vicia sativa', 'L.'], ['Vicia villosa', 'Roth'], ['Fagopyrum esculentum', 'Moench'],
  ['Brassica napus', 'L.'], ['Brassica rapa', 'L.'], ['Raphanus raphanistrum', 'L.'], ['Raphanus sativus', 'L.'], ['Galium aparine', 'L.'],
  ['Fallopia convolvulus', '(L.) Á. Löve'], ['Echinochloa crus-galli', '(L.) P. Beauv.'], ['Pisum sativum', 'L.'], ['Secale cereale', 'L.'],
  ['X Triticosecale', 'Wittm.'],
];
test('com autor = sem autor, em todas as culturas: mesma espécie e classe, nada sem interpretar', () => {
  for (const cultura of Object.keys(PADROES_SEMENTES)) for (const [nome, autor] of NOMES) {
    const com = ler(cultura, '2 ' + nome + ' ' + autor), sem = ler(cultura, '2 ' + nome);
    assert.deepEqual(com.naoLidos, [], cultura + ': ' + nome + ' ' + autor);
    assert.deepEqual(com.itens.map(i => i.slice(1)), sem.itens.map(i => i.slice(1)), cultura + ': ' + nome);
  }
});

test('autor entre parênteses, com classe, com variedade e em lista', () => {
  assert.deepEqual(ler('AVEIA BRANCA', '1 Triticum aestivum (L.)'), ler('AVEIA BRANCA', '1 trigo'));
  assert.deepEqual(ler('AVEIA BRANCA', '1 Lolium multiflorum Lam. (cultivada)').itens, [[1, 'azevém', ['outrasEspCult']]]);
  assert.deepEqual(ler('AVEIA BRANCA', '1 Raphanus sativus L. var. oleiferus Metzg.'), ler('AVEIA BRANCA', '1 Raphanus sativus var. oleiferus'));
  assert.deepEqual(ler('AVEIA BRANCA', '1 Brassica rapa L. var. campestris (L.) Clapham'), ler('AVEIA BRANCA', '1 Brassica rapa var. campestris'));
  assert.deepEqual(ler('AVEIA BRANCA', '2 Triticum aestivum L.; 1 Vicia villosa Roth, 3 Avena fatua L.').itens.map(i => i[0]), [2, 1, 3]);
});

test('o que não é autor continua em conferência; nada novo é reconhecido', () => {
  assert.deepEqual(ler('AVEIA BRANCA', '1 Avena fatua REPASSE').naoLidos, ['REPASSE']);
  assert.deepEqual(ler('AVEIA BRANCA', '1 Triticum aestivum L. REPASSE').naoLidos.length, 1);
  assert.equal(ler('AVEIA BRANCA', '1 Triticum durum L.').naoLidos.length, 1);          // outra espécie: conferir
  assert.equal(ler('AVEIA BRANCA', '1 Hordeum murinum L.').itens[0][1], null);
  assert.equal(ler('AVEIA BRANCA', '1 Raphanus raphanistrum L. (nociva proibida)').conflitos.length, 1);
});

test('status: aveia branca S1 com "1 Triticum aestivum L." fica igual a "1 trigo"; excesso continua reprovando', () => {
  const st = (n, observacao) => invStatusQualidade({ cultura: 'Aveia Branca', cultivar: 'IPR Suprema', categoria: 'S1', germinacao: 95, observacao,
    analises: { 'OFICIAL VIGOR': 95, 'PUREZA': 99.9, 'OUTRAS ESPECIES': n } }).status;
  assert.equal(st(1, '1 trigo'), 'Aprovado');
  assert.equal(st(1, '1 Triticum aestivum L.'), 'Aprovado');
  assert.equal(st(3, '3 Triticum aestivum L.'), 'Reprovado');
});
