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

test('nenhum número da IN 31/2025 entra sem conferência no texto oficial', () => {
  const p = carregar().AVEIA_FORRAGEIRA_IN44;
  assert.equal(p.fonteConferida, null);
  assert.deepEqual(JSON.parse(JSON.stringify(p.massaDosnG)), { cultSilv: null, nocivas: null });
  for (const [cat, v] of Object.entries(p.categorias)) for (const [k, x] of Object.entries(v)) assert.equal(x, null, cat + '.' + k);
});

test('sem limite oficial conferido: os 5 lotes PGW ficam em Revisão técnica, com o motivo, sem reprovação', () => {
  const f = carregar();
  for (const d of PGW) {
    const r = f.invConformidadeAveiaBranca(lote(d));
    assert.equal(r.resultado, 'Revisão técnica', d[0]);
    assert.equal(r.selo, 'IN 44');
    assert.ok(!r.itens.some(i => i.sit === 'falha'), d[0]);
    assert.match(item(r, 'Identificação (OBSERVAÇÃO)')[0].txt, new RegExp('= ' + d[2] + ', igual a OUTRAS ESPÉCIES'));
    assert.match(item(r, 'Classe: nociva tolerada')[0].txt, /máximo: limite oficial não conferido/);
    assert.match(item(r, 'Massa da amostra (DOSN)')[0].txt, /massa exigida pela norma: não conferida/);
    assert.match(r.norma, /texto oficial ainda não conferido/);
  }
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
