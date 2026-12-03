// Inverno › aviso "lotes beneficiados sem registro na Qualidade" (sem navegador).
// Rodar: node --test tests/tela-benef-sem-qualidade.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const trecho = (ini, fim) => { const a = html.indexOf(ini), b = html.indexOf(fim, a); assert.ok(a > 0 && b > a, ini); return html.slice(a, b); };

function carregar(dados) {
  const ctx = { ...dados, CV_META_INVERNO: {} };
  vm.createContext(ctx);
  vm.runInContext(
    trecho('function invBenefCultura(c)', 'function invBenefFmtKg(') +
    trecho('let _invBenefIdx = null;', 'function pesoLoteInverno(') +
    trecho('function invBenefSemQualidade()', 'function invStatusTxt(') +
    trecho('function invServico()', '\n}\n') + '\n}\n' +
    '\nthis.f = { invBenefSemQualidade };', ctx);
  return ctx.f;
}

// códigos como publicados no Beneficiamento em 03/12/2026
const det = (cultura, cultivar, lotes, extra = {}) => ({ cultura, cultivar, detail: lotes.map(lote => ({ lote, bags: 1, kg: 1000, ...extra })) });
const ZVALG = Array.from({ length: 8 }, (_, i) => 'ZVALG5600' + (i + 1));
const BENEF = [
  det('Aveia Branca', 'IPR ESMERALDA', ['27AB50', '27AB51', '27AB52', '27AB53']),
  det('Cevada', 'ABI VALENTE', ZVALG, { empresa: 'AMBEV' }),
  det('Aveia Branca', 'IMPACTA', ['PGWS226002'], { empresa: 'PGW' }),
];
const SERVICO = [{ empresa: 'PGW', cultura: 'AVEIA BRANCA', lote: 'PGWS226002' }];
const ESMERALDA = ['27AB50', '27AB51', '27AB52'].map(lote => ({ cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', lote }));

test('com o código oficial, os 8 lotes da ABI VALENTE saem do aviso e só o 27AB53 fica', () => {
  const qual = [...ESMERALDA, ...ZVALG.map(lote => ({ cultura: 'Cevada', cultivar: 'ABI VALENTE', lote, lote_origem: 'CAMPO' }))];
  const f = carregar({ LOTS_INVERNO: qual, BENEF_INVERNO: BENEF, LOTS_SERVICO_INVERNO: SERVICO });
  assert.deepEqual([...f.invBenefSemQualidade().map(b => b.lote)], ['27AB53']);
});

test('com o lote de origem no lugar do código (comportamento antigo), o aviso lista os 8 + 27AB53', () => {
  const qual = [...ESMERALDA, ...ZVALG.map((_, i) => ({ cultura: 'Cevada', cultivar: 'ABI VALENTE', lote: 'CAMPO ' + (i + 1) }))];
  const f = carregar({ LOTS_INVERNO: qual, BENEF_INVERNO: BENEF, LOTS_SERVICO_INVERNO: SERVICO });
  assert.deepEqual([...f.invBenefSemQualidade().map(b => b.lote)], ['27AB53', ...ZVALG]);
});

test('mesmo código em outra cultura não conta como registro (vínculo por cultura + lote)', () => {
  const qual = [...ESMERALDA, ...ZVALG.map(lote => ({ cultura: 'Trigo', cultivar: 'X', lote }))];
  const f = carregar({ LOTS_INVERNO: qual, BENEF_INVERNO: BENEF, LOTS_SERVICO_INVERNO: SERVICO });
  assert.deepEqual([...f.invBenefSemQualidade().map(b => b.lote)], ['27AB53', ...ZVALG]);
});
