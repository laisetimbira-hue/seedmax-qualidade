// Tela Inverno: lote "226001.0" (gravado pelo robô antigo) é o mesmo lote "226001" do
// Beneficiamento — vínculo, peso e aviso "sem registro na Qualidade". Sufixos reais ficam.
// Rodar: node --test tests/tela-lote-inverno-decimal.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function trecho(ini, fim) {
  const a = html.indexOf(ini), b = html.indexOf(fim, a);
  assert.ok(a >= 0 && b > a, 'trecho não encontrado: ' + ini);
  return html.slice(a, b);
}

// IL CAPO como está hoje no Firestore (LOTS_INVERNO e BENEF_INVERNO)
const BENEF = [{ cultivar: 'IL CAPO', cultura: 'Trigo', detail: [
  { lotId: 'INV2626_TRIGO_226001', lote: '226001', cultivar: 'IL CAPO', bags: 20, peso_bag: 1000, kg: 20000 },
  { lotId: 'INV2626_TRIGO_226002', lote: '226002', cultivar: 'IL CAPO', bags: 20, peso_bag: 1000, kg: 20000 },
  { lotId: 'INV2626_TRIGO_226003', lote: '226003', cultivar: 'IL CAPO', bags: 6, peso_bag: 1000, kg: 6000 },
] }];
const lot = (lote, kg) => ({ cultura: 'Trigo', cultivar: 'IL CAPO', categoria: 'GE', lote, kg, lotId: 'INV2626_' + lote.replace('.', '-') });

function carregar(lots, benef = BENEF) {
  const ctx = { LOTS_INVERNO: lots, BENEF_INVERNO: benef, LOTS_SERVICO_INVERNO: [], LOTES_COMPRADOS_INVERNO: [], CV_META_INVERNO: {} };
  vm.createContext(ctx);
  vm.runInContext(trecho('function invBenefCultura(c)', 'function invBenefFmtKg(kg)')
    + trecho('let _invOrigemIdx = null;', 'function invOrigemBenef(')
    + trecho('let _invBenefIdx = null;', 'function invFmtKg(kg)')
    + trecho('function invServico()', 'let filteredInvernoServico')
    + '\nthis.f = { invCodigoLote, invChaveLote, invBenefSemQualidade, pesoLoteInverno, invIndiceOrigem };', ctx);
  return ctx.f;
}

test('código para comparar: só dígitos + ".0" perde o ".0"', () => {
  const { invCodigoLote: c } = carregar([]);
  assert.equal(c('226001.0'), '226001');
  assert.equal(c(' 226001.0 '), '226001');
  assert.equal(c(226001), '226001');
  for (const real of ['226001', '226001A', '226001.5', '226001.00', '27T90', '27T90.0', 'PGWS226002B', '226005-1'])
    assert.equal(c(real), real, real);
  assert.equal(c('27ab10'), '27AB10');
});

test('IL CAPO com ".0" (dado atual do banco) casa com o Beneficiamento: sem aviso e com peso', () => {
  const f = carregar([lot('226001.0', 20), lot('226002.0', 20), lot('226003.0', 6)]);
  assert.deepEqual(Array.from(f.invBenefSemQualidade(), b => b.lote), []);
  const p = f.pesoLoteInverno(lot('226003.0', 6));
  assert.equal(p.fonte, 'benef');
  assert.equal(p.kg, 6000);
  assert.equal(p.bags, 6);
  assert.ok(f.invIndiceOrigem().proprios.has('TRIGO|226001'));
});

test('depois da correção do robô ("226001") continua casando', () => {
  const f = carregar([lot('226001', 20), lot('226002', 20), lot('226003', 6)]);
  assert.deepEqual(Array.from(f.invBenefSemQualidade(), b => b.lote), []);
  assert.equal(f.pesoLoteInverno(lot('226002', 20)).kg, 20000);
});

test('aviso continua para lote realmente ausente e sufixo real não é unido', () => {
  const f = carregar([lot('226001', 20), lot('226002A', 20)]);
  assert.deepEqual(Array.from(f.invBenefSemQualidade(), b => b.lote), ['226002', '226003']);
  assert.equal(f.pesoLoteInverno(lot('226002A', 20)).fonte, 'sem-benef');
});

test('mesmo número em outra cultura não vincula', () => {
  const f = carregar([{ ...lot('226001.0', 20), cultura: 'Cevada' }]);
  assert.equal(f.pesoLoteInverno({ ...lot('226001.0', 20), cultura: 'Cevada' }).fonte, 'sem-benef');
  assert.equal(f.invBenefSemQualidade().length, 3);
});
