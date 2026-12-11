// Inverno: a coluna de germinação (inclusive GER. ROLO DE PAPEL) não é tomada como vigor nem repetida
// em "outras análises"; a germinação mostrada e usada no status é o campo "germinacao" do robô.
// Sem navegador. Rodar: node --test tests/tela-germinacao-inverno.test.mjs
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
  '\nthis.f = { invEhGerminacao, invEhVigor, invVigorTexto, invAnalisesOutras, invStatusQualidade };', ctx);
const f = ctx.f;

test('nomes de germinação: mesma regra do robô', () => {
  for (const n of ['OFICIAL GERMINAÇÃO', 'GERMINAÇÃO UCS %', 'GERMINAÇÃO SCV %', 'GER. ROLO DE PAPEL', 'OFICIAL GER. ROLO DE PAPEL'])
    assert.ok(f.invEhGerminacao(n), n);
  for (const n of ['ROLO DE PAPEL E.A.', 'OFICIAL ROLO DE PAPEL E.A.', 'OFICIAL VIGOR', 'TETRAZOLIO VIABILIDADE', 'TZ VIGOR (1-3)', 'PUREZA', 'GERAL'])
    assert.ok(!f.invEhGerminacao(n), n);
});

test('lote PGW: germinação e vigor E.A. ficam cada um no seu lugar', () => {
  const l = { empresa: 'PGW', germinacao: 92,
    analises: { 'GER. ROLO DE PAPEL': 92, 'ROLO DE PAPEL E.A.': 99, 'TETRAZOLIO VIABILIDADE': 99, 'PH': 45.2 } };
  assert.equal(f.invVigorTexto(l), '99%');                       // E.A. continua sendo o vigor
  const outras = f.invAnalisesOutras(l);
  assert.ok(!outras.includes('GER. ROLO DE PAPEL'));             // germinação não se repete
  assert.ok(!outras.includes('ROLO DE PAPEL E.A.'));             // vigor já está na coluna
  const it = f.invStatusQualidade(l).itens.find(i => i.det === 'Germinação');
  assert.ok(it && /92/.test(it.txt || it.texto || JSON.stringify(it)), 'germinação entra no status');
});

test('sem germinação: continua pendente, E.A. e TZ nunca viram germinação', () => {
  const l = { empresa: 'PGW', germinacao: null, analises: { 'ROLO DE PAPEL E.A.': 99, 'TETRAZOLIO VIABILIDADE': 99 } };
  const it = f.invStatusQualidade(l).itens.find(i => i.det === 'Germinação');
  assert.ok(it && /pendente|sem resultado/i.test(JSON.stringify(it)));
});
