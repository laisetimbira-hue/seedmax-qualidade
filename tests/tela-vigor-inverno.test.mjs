// Inverno: o vigor que existe aparece na tabela (Lotes Detalhados, PGW, Beneficiamento) e nos PDFs,
// com o mesmo resultado usado pelo status de qualidade. Sem navegador. Rodar: node --test tests/tela-vigor-inverno.test.mjs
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
  '\nthis.f = { invEhVigor, invVigorResultado, invVigorTexto, invVigorCelula, invAnalisesOutras, invStatusQualidade };', ctx);
const f = ctx.f;
const vigorSt = l => f.invStatusQualidade(l).itens.find(i => i.det === 'Vigor');

test('vigor gravado só no campo do robô (PGW/AMBEV/comprados) aparece na célula', () => {
  assert.ok(f.invVigorCelula({ vigor: 88, analises: {} }).includes('>88%<'));
  assert.ok(f.invVigorCelula({ vigor: 87.5 }).includes('>87,5%<'));
});

test('vigor só em analises aparece (qualquer nome de coluna com VIGOR)', () => {
  assert.equal(f.invVigorTexto({ analises: { 'OFICIAL VIGOR': 91 } }), '91%');
  assert.equal(f.invVigorTexto({ analises: { 'VIGOR SCV %': 84 } }), '84%');
  assert.equal(f.invVigorTexto({ analises: { '         OFICIAL VIGOR': 90 } }), '90%');
});

test('prioriza o oficial: coluna OFICIAL > campo do robô > outra coluna', () => {
  assert.equal(f.invVigorTexto({ vigor: 80, analises: { 'VIGOR UCS %': 80, 'OFICIAL VIGOR': 92 } }), '92%');
  assert.equal(f.invVigorTexto({ vigor: 85, analises: { 'VIGOR SCV %': 70 } }), '85%');
  assert.equal(f.invVigorTexto({ analises: { 'VIGOR SCV %': 70, 'OFICIAL VIGOR': 86 } }), '86%');
});

test('célula formatada como % (0,85) aparece como 85%, sem mudar o valor gravado', () => {
  const l = { vigor: 0.85, analises: { 'OFICIAL VIGOR': 0.85 }, analises_pct: ['OFICIAL VIGOR'] };
  assert.equal(f.invVigorTexto(l), '85%');
  assert.equal(f.invVigorTexto({ analises: { 'VIGOR UCS %': 0.875 }, analises_pct: ['VIGOR UCS %'] }), '87,5%');
  assert.equal(l.analises['OFICIAL VIGOR'], 0.85); assert.equal(l.vigor, 0.85);
  // o campo do robô herda a marca da mesma célula guardada em analises
  assert.equal(f.invVigorTexto({ vigor: 0.9, analises: { 'VIGOR UCS %': 0.9 }, analises_pct: ['VIGOR UCS %'] }), '90%');
});

test('texto e valor ambíguo ficam como na planilha; sem resultado é —, nunca 0', () => {
  assert.equal(f.invVigorTexto({ analises: { 'OFICIAL VIGOR': '88%' } }), '88%');
  assert.equal(f.invVigorTexto({ analises: { 'OFICIAL VIGOR': 'em análise' } }), 'em análise');
  assert.equal(f.invVigorTexto({ analises: { 'OFICIAL VIGOR': 0.85 } }), '0,85');   // sem marca de %: sem unidade inventada
  assert.equal(f.invVigorTexto({}), '—');
  assert.equal(f.invVigorTexto({ vigor: null, analises: { 'OFICIAL VIGOR': '' } }), '—');
  assert.equal(f.invVigorCelula({ analises: {} }), '—');
  assert.equal(f.invVigorResultado({ vigor: null, analises: {} }), null);
  assert.equal(f.invVigorTexto({ vigor: 0 }), '0%');                                 // zero lançado é resultado
});

test('TZ vigor (escala 1–3) não é tomado como vigor %', () => {
  assert.equal(f.invVigorTexto({ analises: { 'TZ VIGOR (1-3)': 2 } }), '—');
  assert.equal(f.invVigorTexto({ analises: { 'TETRAZOLIO VIGOR': 2, 'OFICIAL VIGOR': 90 } }), '90%');
});

test('célula e status usam o mesmo vigor; critérios inalterados', () => {
  assert.equal(vigorSt({ vigor: 85, analises: {} }).sit, 'ok');
  assert.equal(vigorSt({ vigor: 79, analises: {} }).sit, 'falha');
  assert.equal(vigorSt({ analises: { 'OFICIAL VIGOR': 80 } }).sit, 'ok');
  assert.equal(vigorSt({ analises: { 'OFICIAL VIGOR': 0.85 }, analises_pct: ['OFICIAL VIGOR'] }).sit, 'ok');
  assert.equal(vigorSt({ analises: { 'OFICIAL VIGOR': 0.79 }, analises_pct: ['OFICIAL VIGOR'] }).sit, 'falha');
  assert.equal(vigorSt({ analises: { 'OFICIAL VIGOR': 0.85 } }).sit, 'revisao');   // ambíguo continua em revisão
  assert.equal(vigorSt({ vigor: 70, analises: { 'OFICIAL VIGOR': 90 } }).sit, 'ok');   // oficial prevalece
  assert.equal(vigorSt({ analises: {} }).sit, 'info');                                    // não analisado
});

test('o vigor mostrado na coluna não se repete em Outras análises', () => {
  const out = f.invAnalisesOutras({ analises: { 'OFICIAL VIGOR': 88, 'VIGOR UCS %': 85, 'UMIDADE': 12 } });
  assert.ok(!out.includes('OFICIAL VIGOR'));
  assert.ok(out.includes('VIGOR UCS %') && out.includes('UMIDADE'));
});

test('todas as telas e PDFs do Inverno usam a mesma leitura de vigor', () => {
  assert.ok(!/invAnaliseCelula\([lr], 'vigor'\)/.test(html));
  assert.ok(!/ldServAnalise\(l, 'vigor'\)/.test(html));
  assert.ok(!/v\('vigor'\)/.test(html));
  assert.equal((html.match(/\$\{invVigorCelula\(l\)\}/g) || []).length, 2);   // Lotes Detalhados e PGW (Reanálises: vigor anterior via ant)
  assert.equal((html.match(/\$\{invVigorCelula\(r\)\}/g) || []).length, 1);   // Beneficiamento (Prestação de Serviço)
});

test('envelhecimento acelerado: ROLO DE PAPEL E.A., ENVELHECIMENTO ACELERADO e VIGOR EA são vigor', () => {
  for (const k of ['ROLO DE PAPEL E.A.', 'OFICIAL ROLO DE PAPEL E.A.', 'ENVELHECIMENTO ACELERADO', 'VIGOR EA', 'VIGOR', 'E.A. %'])
    assert.ok(f.invEhVigor(k), k);
  for (const k of ['GER. ROLO DE PAPEL', 'OFICIAL GER. ROLO DE PAPEL', 'OFICIAL GERMINAÇÃO', 'TZ VIGOR (1-3)', 'TETRAZOLIO VIGOR',
    'TETRAZOLIO VIABILIDADE', 'PESO HECTOLITRICO', 'MATERIAL INERTE', 'DATA'])
    assert.ok(!f.invEhVigor(k), k);
  assert.equal(f.invVigorTexto({ analises: { 'ROLO DE PAPEL E.A.': 87 } }), '87%');
  assert.equal(f.invVigorTexto({ analises: { 'ENVELHECIMENTO ACELERADO': 83.5 } }), '83,5%');
  assert.equal(f.invVigorTexto({ analises: { 'ROLO DE PAPEL E.A.': 0.87 }, analises_pct: ['ROLO DE PAPEL E.A.'] }), '87%');
  // germinação no rolo de papel não vira vigor
  assert.equal(f.invVigorTexto({ analises: { 'GER. ROLO DE PAPEL': 95 } }), '—');
});

test('envelhecimento acelerado: oficial prevalece e entra no status com os mesmos critérios', () => {
  assert.equal(f.invVigorTexto({ analises: { 'ROLO DE PAPEL E.A.': 78, 'OFICIAL ROLO DE PAPEL E.A.': 86 } }), '86%');
  assert.equal(f.invVigorTexto({ analises: { 'ROLO DE PAPEL E.A.': 78, '         OFICIAL VIGOR': 90 } }), '90%');
  assert.equal(vigorSt({ analises: { 'ROLO DE PAPEL E.A.': 85 } }).sit, 'ok');
  assert.equal(vigorSt({ analises: { 'ROLO DE PAPEL E.A.': 79 } }).sit, 'falha');
  assert.equal(vigorSt({ analises: { 'ROLO DE PAPEL E.A.': 0.79 }, analises_pct: ['ROLO DE PAPEL E.A.'] }).sit, 'falha');
  assert.equal(vigorSt({ analises: { 'ROLO DE PAPEL E.A.': 70, 'OFICIAL ROLO DE PAPEL E.A.': 88 } }).sit, 'ok');
  assert.equal(vigorSt({ analises: { 'TZ VIGOR (1-3)': 2, 'GER. ROLO DE PAPEL': 95 } }).sit, 'info');   // não analisado
});
