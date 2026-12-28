// Aveia branca: cevada (Hordeum vulgare L.) na DOSN é outra espécie cultivada, e o parecer sai sozinho.
// Caso real 27AB50 (IPR Esmeralda, S1, 2 Hordeum vulgare L.): ficava em Revisão técnica por falta da espécie na lista.
// Limites: IN MAPA 44/2016 alterada pela IN 31/2025, Anexo II, Avena sativa L. (60 g): C1/C2 1, S1 2, S2 10.
// Rodar: node --test tests/tela-aveia-cevada-dosn.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function trecho(ini, fim) {
  const a = html.indexOf(ini), b = html.indexOf(fim, a + 1);
  assert.ok(a > 0 && b > a, 'trecho não encontrado: ' + ini);
  return html.slice(a, b);
}
const ctx = {}; vm.createContext(ctx);
vm.runInContext(trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
  trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
  '\nthis.st = invStatusQualidade;', ctx);

const lote = (observacao, outras, extra = {}) => ({
  cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1', lote: '27AB50', germinacao: 91, vigor: 87, observacao,
  analises: { PUREZA: 99.9, 'OUTRAS ESPECIES': outras, 'GER. ROLO DE PAPEL': 58, 'ROLO DE PAPEL E.A.': 80,
    'OFICIAL GERMINAÇÃO': 91, 'OFICIAL VIGOR': 87 }, ...extra });

test('27AB50 real: 2 Hordeum vulgare L. em S1 = no limite → Aprovado, com os resultados oficiais', () => {
  const l = lote('2 Hordeum vulgare L.', 2), copia = JSON.stringify(l), s = ctx.st(l);
  assert.equal(s.status, 'Aprovado');
  assert.match(s.itens.find(i => i.det === 'Germinação').txt, /^91%/);
  assert.match(s.itens.find(i => i.det === 'Vigor').txt, /^87%/);
  assert.equal(JSON.stringify(l), copia);   // resultados do laboratório intactos
});

test('todas as grafias da cevada são reconhecidas', () => {
  for (const o of ['2 cevadas', '2 cevada', '2 Hordeum vulgare', '2 Hordeum vulgare L', '2 hordeum vulgare l.', '1 cevada; 1 Hordeum vulgare L.'])
    assert.equal(ctx.st(lote(o, 2)).status, 'Aprovado', o);
});

test('acima do limite da categoria reprova, somando as outras cultivadas', () => {
  for (const [o, n, categoria, lim] of [['3 Hordeum vulgare L.', 3, 'S1', 'S1: 2'], ['2 Hordeum vulgare L.', 2, 'C1', 'C1: 1'],
    ['1 Hordeum vulgare L.; 2 trigos', 3, 'S1', 'S1: 2']]) {
    const s = ctx.st(lote(o, n, { categoria }));
    assert.equal(s.status, 'Reprovado', o + ' ' + categoria);
    assert.ok(s.motivo.includes('outra espécie cultivada · limite ' + lim + ' em 60 g'), s.motivo);
  }
  assert.equal(ctx.st(lote('10 Hordeum vulgare L.', 10, { categoria: 'S2' })).status, 'Aprovado');
});

test('dúvida real continua em Revisão técnica', () => {
  assert.equal(ctx.st(lote('2 Hordeum vulgare L.', 3)).status, 'Revisão técnica');          // contagem divergente
  assert.equal(ctx.st(lote('2 Hordeum murinum', 2)).status, 'Revisão técnica');             // outra espécie
  assert.equal(ctx.st(lote('2 Hordeum', 2)).status, 'Revisão técnica');                     // só o gênero
  assert.equal(ctx.st(lote('2 Hordeum vulgare L. (nociva proibida)', 2)).status, 'Revisão técnica');   // classe contraditória
});
