// Aveia branca FORRAGEIRA: padrão da IN MAPA 44/2016 alterada pela IN MAPA 31/2025 (sem navegador).
// Regra: só número conferido no texto oficial é aplicado; sem ele → Revisão técnica com o motivo.
// Rodar: node --test tests/tela-aveia-forrageira.test.mjs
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
// contexto novo a cada carga: os valores de teste nunca vazam para outro teste
function carregar(valores) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nthis.f = { invConformidadeAveiaBranca, invConformidadeAveiaHtml, AVEIA_FORRAGEIRA_IN44 };', ctx);
  if (valores) {
    const p = ctx.f.AVEIA_FORRAGEIRA_IN44;
    p.fonteConferida = 'VALORES FICTÍCIOS DE TESTE';
    p.massaDosnG.cultSilv = valores.massa[0]; p.massaDosnG.nocivas = valores.massa[1];
    Object.assign(p.categorias.S2, valores.S2);
  }
  return ctx.f;
}
const item = (r, det) => r.itens.filter(i => i.det === det);
// lotes da PGW como na planilha atualizada (Impacta S2, massa 1.000 g, soma da OBSERVAÇÃO = OUTRAS ESPECIES)
const PGW = [
  ['PGWS226002', 99.8, 162, '30 Brassica rapa + 126 Avena fatua + 6 trigos'],
  ['PGWS226002A', 99.4, 70, '1 Brassica rapa + 68 Avena fatua + 1 trigo'],
  ['PGWS226002B', 99.5, 121, '32 Brassica rapa + 88 Avena fatua + 1 trigo'],
  ['PGWS226002C', 99.2, 120, '7 Brassica rapa + 113 Avena fatua '],
  ['PGWS226002D', 98.8, 238, '111 Brassica rapa + 127 Avena fatua REPASSE'],
];
const lote = ([lote, pureza, oe, obs], extra = {}) => ({ lote, empresa: 'PGW', cultura: 'AVEIA BRANCA', cultivar: 'IMPACTA', categoria: 'S2',
  germinacao: null, status: null, observacao: obs, analises: { 'Massa (g)': 1000, 'PUREZA': pureza, 'OUTRAS ESPECIES': oe }, ...extra });
// valores FICTÍCIOS só para exercitar a regra (não são os da norma)
const FICT = { massa: [100, 500], S2: { pureza: 97, germ: 80, aveiaPreta: 4, outrasEspCult: 5, silvestre: 4, nocTolerada: 10, nocProibida: 0 } };

test('valores transcritos do DOU (IN 31/2025, Anexos I e II, Avena sativa L.); germinação não conferida', () => {
  const p = carregar().AVEIA_FORRAGEIRA_IN44;
  assert.match(p.fonteConferida, /DOU de 30\/10\/2025, Edição 207, Seção 1, p\. 5/);
  assert.deepEqual(JSON.parse(JSON.stringify(p.massaDosnG)), { cultSilv: 60, nocivas: 600 });
  const c = JSON.parse(JSON.stringify(p.categorias));
  const col = k => ['BÁSICA', 'C1', 'C2', 'S1', 'S2'].map(cat => c[cat][k]);
  assert.deepEqual(col('pureza'), [98, 98, 98, 97, 96]);
  assert.deepEqual(col('outrasEspCult'), [0, 1, 1, 2, 10]);
  assert.deepEqual(col('aveiaPreta'), [0, 2, 2, 5, 10]);            // (Outras espécies de aveia)
  assert.deepEqual(col('silvestre'), [0, 1, 1, 2, 4]);
  assert.deepEqual(col('nocTolerada'), [1, 3, 3, 6, 12]);
  assert.deepEqual(col('nocProibida'), [0, 0, 0, 0, 0]);
  assert.deepEqual(col('germ'), [null, null, null, null, null]);   // coluna cortada na cópia conferida
});

test('lotes PGW (Impacta S2, 1.000 g) pelo padrão oficial: Avena fatua acima de 12 → Não conforme', () => {
  const f = carregar();
  const esperado = { PGWS226002: 'Não conforme', PGWS226002A: 'Não conforme', PGWS226002B: 'Não conforme', PGWS226002C: 'Não conforme', PGWS226002D: 'Não conforme' };
  for (const d of PGW) {
    const r = f.invConformidadeAveiaBranca(lote(d));
    assert.equal(r.resultado, esperado[d[0]], d[0]);
    const tol = item(r, 'Classe: nociva tolerada')[0];
    assert.equal(tol.sit, 'falha');
    assert.match(tol.txt, /máximo 12 em 600 g/);
    assert.equal(item(r, 'Pureza')[0].sit, 'ok');                   // ≥ 96,0%
    assert.match(item(r, 'Massa da amostra (DOSN)')[0].txt, /^1\.000 g · mínimo 600 g para nocivas e 60 g para cultivadas e silvestres/);
  }
  const r0 = f.invConformidadeAveiaBranca(lote(PGW[0]));
  assert.match(item(r0, 'Classe: outra espécie cultivada')[0].txt, /^6 sementes .* máximo 10/);   // trigo dentro
  assert.equal(item(r0, 'Classe: outra espécie cultivada')[0].sit, 'ok');
  // germinação lançada: mínimo não conferido → item em revisão (não reprova nem aprova)
  const g = f.invConformidadeAveiaBranca(lote(['X', 99, 0, null], { germinacao: 92, status: 'Aprovado' }));
  assert.equal(g.resultado, 'Revisão técnica');
  assert.match(item(g, 'Germinação')[0].txt, /limite oficial não conferido/);
});

test('com limites conferidos: excesso de nociva tolerada reprova; massa exigida por classe é respeitada', () => {
  const f = carregar(FICT);
  const r = f.invConformidadeAveiaBranca(lote(PGW[1]));                 // 68 A. fatua, 1 trigo, 1 B. rapa
  assert.equal(r.resultado, 'Não conforme');
  assert.match(item(r, 'Classe: nociva tolerada')[0].txt, /^68 sementes identificadas na OBSERVAÇÃO · máximo 10 em 500 g/);
  assert.equal(item(r, 'Classe: nociva tolerada')[0].sit, 'falha');
  assert.equal(item(r, 'Classe: outra espécie cultivada')[0].sit, 'ok');   // 1 trigo ≤ 5
  assert.match(item(r, 'Massa da amostra (DOSN)')[0].txt, /^1\.000 g · mínimo 500 g para nocivas e 100 g para cultivadas e silvestres/);
  assert.match(r.norma, /VALORES FICTÍCIOS DE TESTE/);
});

test('com limites conferidos e tudo dentro: Conforme; massa abaixo da exigida: Revisão técnica', () => {
  const f = carregar(FICT);
  const ok = lote(['X', 99.0, 3, '2 Avena fatua + 1 trigo'], { germinacao: 90, status: 'Aprovado' });
  assert.equal(f.invConformidadeAveiaBranca(ok).resultado, 'Conforme');
  const pouca = { ...ok, analises: { ...ok.analises, 'Massa (g)': 400 } };    // < 500 g exigidos para nocivas
  const r = f.invConformidadeAveiaBranca(pouca);
  assert.equal(r.resultado, 'Revisão técnica');
  assert.equal(item(r, 'Classe: nociva tolerada')[0].sit, 'revisao');
  // excesso vale mesmo em amostra menor
  const exc = { ...pouca, observacao: '20 Avena fatua', analises: { ...pouca.analises, 'OUTRAS ESPECIES': 20 } };
  assert.equal(f.invConformidadeAveiaBranca(exc).resultado, 'Não conforme');
});

test('com limites conferidos: pureza abaixo do mínimo reprova; Brassica rapa sem variedade só reprova se exceder em qualquer classe', () => {
  const f = carregar(FICT);
  assert.equal(f.invConformidadeAveiaBranca(lote(['X', 96.9, 0, null])).resultado, 'Não conforme');
  // 7 B. rapa: cabe como cultivada (5) + silvestre (4)? 7 ≤ 10+4+5 → não prova excesso → revisão
  assert.equal(f.invConformidadeAveiaBranca(lote(['X', 99, 7, '7 Brassica rapa'], { germinacao: 90 })).resultado, 'Revisão técnica');
  // 30 B. rapa > 10 + 4 + 5 em qualquer classificação → Não conforme
  assert.equal(f.invConformidadeAveiaBranca(lote(['X', 99, 30, '30 Brassica rapa'], { germinacao: 90 })).resultado, 'Não conforme');
});

test('soma divergente continua em Revisão técnica mesmo com limites conferidos', () => {
  const f = carregar(FICT);
  const r = f.invConformidadeAveiaBranca(lote(['X', 99, 6, '30 Brassica rapa + 126 Avena fatua + 6 trigos']));
  assert.equal(r.resultado, 'Revisão técnica');
  assert.ok(!r.itens.some(i => i.sit === 'falha'));
});

test('status interno de germinação e dados do lote não mudam', () => {
  const f = carregar(FICT);
  const l = lote(PGW[0], { germinacao: 95, status: 'Aprovado' });
  const antes = JSON.stringify(l);
  assert.equal(f.invConformidadeAveiaBranca(l).resultado, 'Não conforme');
  f.invConformidadeAveiaHtml(l);
  assert.equal(JSON.stringify(l), antes);
  assert.equal(l.status, 'Aprovado');
});

test('grão continua no Anexo VI da IN 45 (massa 1.000 g), sem mistura com o padrão de forrageira', () => {
  const f = carregar(FICT);
  const ctxRnc = f.invConformidadeAveiaBranca({ cultura: 'AVEIA BRANCA', cultivar: 'URS CORONA', categoria: 'S2', analises: {} });
  assert.equal(ctxRnc.selo, 'Parecer');                                   // fora do RNC conferido: nenhum padrão
  assert.equal(ctxRnc.resultado, 'Revisão técnica');
});
