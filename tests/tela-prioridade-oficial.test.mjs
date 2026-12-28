// Qualidade: em cada parâmetro o resultado OFICIAL tem prioridade na tela, nos PDFs e no status;
// sem oficial, vale o não oficial disponível. Nada se mistura entre parâmetros e nada é inventado.
// Sem navegador. Rodar: node --test tests/tela-prioridade-oficial.test.mjs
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
  trecho('// -------- REANÁLISES (Inverno) --------', '// -------- CULTIVARES --------') +
  '\nthis.f = { invAnaliseSelecionar, invVigorResultado, invVigorTexto, invAnaliseTzTexto, invEhGerminacao, invStatusQualidade, invReanaliseDeRegistro };',
  Object.assign(ctx, { LOCAL_RASTREL_INVERNO: { lotes: {} } }));
const f = ctx.f;
const item = (l, det) => f.invStatusQualidade(l).itens.find(i => i.det === det);

// 27AB01 como está hoje no Firestore (oficial e interno muito diferentes)
const AB01 = { cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'C1', lote: '27AB01', germinacao: 80,
  analises: { 'OFICIAL PMS': 23.7, 'TETRAZOLIO VIABILIDADE': 99, PUREZA: 99.4, 'GER. ROLO DE PAPEL': 94,
    'ROLO DE PAPEL E.A.': 93, 'OFICIAL GERMINAÇÃO': 80, 'OFICIAL VIGOR': 75 } };

test('vigor: OFICIAL vence o interno e o campo do robô, na tela e no status', () => {
  assert.equal(f.invVigorTexto(AB01), '75%');
  assert.equal(f.invVigorTexto({ ...AB01, vigor: 93 }), '75%');
  assert.match(item(AB01, 'Vigor').txt, /^75%/);
  assert.match(item(AB01, 'Germinação').txt, /^80%/);
});

test('sem oficial: usa o resultado disponível', () => {
  const l = { analises: { 'GER. ROLO DE PAPEL': 64, 'ROLO DE PAPEL E.A.': 77, 'OFICIAL PMS': 23.1 }, germinacao: 64 };
  assert.equal(f.invVigorTexto(l), '77%');
  assert.equal(f.invAnaliseSelecionar(l, 'pms')[1], 23.1);
});

test('PMS, TZ e PH: coluna OFICIAL primeiro, qualquer posição na planilha', () => {
  const l = { analises: { PMS: 36.9, '     OFICIAL PMS': 37.4, 'TETRAZOLIO VIABILIDADE': 97,
    'OFICIAL TETRAZOLIO VIABILIDADE': 99, 'PH': 77, 'OFICIAL PH': 78.5 } };
  assert.equal(f.invAnaliseSelecionar(l, 'pms')[1], 37.4);
  assert.equal(f.invAnaliseTzTexto(l), '99%');
  assert.equal(f.invAnaliseSelecionar(l, 'ph')[1], 78.5);
  assert.equal(f.invAnaliseSelecionar({ analises: { 'PH ': 77 } }, 'ph')[1], 77);
});

test('um parâmetro nunca é lido de outro', () => {
  // só existe vigor oficial: PMS/PH/TZ continuam sem resultado; TZ vigor não é vigor
  const l = { analises: { 'OFICIAL VIGOR': 81, 'TZ VIGOR (1-3)': 2 } };
  assert.equal(f.invAnaliseSelecionar(l, 'pms'), null);
  assert.equal(f.invAnaliseSelecionar(l, 'ph'), null);
  assert.equal(f.invAnaliseTzTexto(l), '—');
  assert.equal(f.invVigorTexto({ analises: { 'TZ VIGOR (1-3)': 2 } }), '—');
  // OFICIAL AMBEV = germinação oficial da cevada; O.C AMBEV = outras cultivares
  assert.equal(f.invEhGerminacao('OFICIAL AMBEV'), true);
  assert.equal(f.invEhGerminacao('O.C AMBEV'), false);
});

test('reanálise sem campo do robô: coluna OFICIAL primeiro', () => {
  const r = f.invReanaliseDeRegistro({ analises: { 'ROLO DE PAPEL E.A.': 90, 'OFICIAL VIGOR': 97, 'PUREZA': 99, 'OFICIAL PUREZA': 100 } });
  assert.equal(r.vigor.valor, 97);
  assert.equal(r.pureza.valor, 100);
});
