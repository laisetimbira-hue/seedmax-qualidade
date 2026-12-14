// Tela Inverno › Beneficiamento: filtro por UBS no lugar de "todas as localizações".
// Rodar: node --test tests/tela-benef-inverno-ubs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function carregar(local) {
  const ini = html.indexOf('function invBenefEsc(v)');
  const fim = html.indexOf('// ---- Origem de cada linha do Beneficiamento');
  const ctx = { LOCAL_RASTREL_INVERNO: local };
  vm.createContext(ctx);
  vm.runInContext(html.slice(ini, fim) + '\nthis.f = { invUbsDe, invUbsRotulo, INV_UBS_SEM };', ctx);
  return ctx.f;
}

const LOCAL = { lotes: {
  INV2626_TRIGO_T1: { posicoes: [{ posicao: 'A4B14', bags: 20, fonte: 'mapa' }] },
} };

test('filtro da tela é por UBS, não mais por localização', () => {
  assert.match(html, /id="inv-benef-local"[^>]*aria-label="Filtrar por UBS"><option value="">Todas as UBS<\/option>/);
  assert.ok(!html.includes('Todas as localizações'));
  assert.match(html, /if \(loc && invUbsDe\(x\.d\) !== loc\) return false;/);
});

test('UBS vem da localização da planilha (nome conhecido, com ou sem acento/prefixo)', () => {
  const f = carregar(LOCAL);
  assert.equal(f.invUbsDe({ localizacao: 'CAMBAÍ' }), 'CAMBAÍ');
  assert.equal(f.invUbsDe({ localizacao: 'UBS cambai' }), 'CAMBAÍ');
  assert.equal(f.invUbsDe({ localizacao: 'Giovelli' }), 'GIOVELLI');
  assert.equal(f.invUbsDe({ localizacao: 'SIMAO' }), 'SIMÃO');
  assert.equal(f.invUbsDe({ localizacao: 'SCV' }), 'SCV');
  assert.equal(f.invUbsDe({ ubs: 'CERENNA', localizacao: 'A4B14' }), 'CERENNA');
});

test('posição de armazém (planilha ou RASTREL) conta como SCV', () => {
  const f = carregar(LOCAL);
  assert.equal(f.invUbsDe({ localizacao: 'A4B14' }), 'SCV');
  assert.equal(f.invUbsDe({ localizacao: 'Armazém 3' }), 'SCV');
  assert.equal(f.invUbsDe({ lotId: 'INV2626_TRIGO_T1', localizacao: null }), 'SCV');
});

test('cultivar em duas UBS fica separada pelo filtro; todas mostra as duas', () => {
  const f = carregar(LOCAL);
  const detail = [
    { lote: 'S1', localizacao: 'SCV', bags: 10 },
    { lote: 'S2', localizacao: 'CAMBAÍ', bags: 5 },
    { lote: 'S3', localizacao: 'A3B12', bags: 7 },
  ];
  const porUbs = u => detail.filter(d => !u || f.invUbsDe(d) === u);
  assert.deepEqual(porUbs('SCV').map(d => d.lote), ['S1', 'S3']);
  assert.deepEqual(porUbs('CAMBAÍ').map(d => d.lote), ['S2']);
  assert.equal(porUbs('').length, 3);
});

test('localização desconhecida vira opção própria; sem localização não some', () => {
  const f = carregar(LOCAL);
  assert.equal(f.invUbsDe({ localizacao: 'UBS NOVA DO SUL' }), 'UBS NOVA DO SUL');
  assert.equal(f.invUbsDe({}), f.INV_UBS_SEM);
  assert.equal(f.invUbsRotulo(f.INV_UBS_SEM), 'Sem UBS informada');
  assert.equal(f.invUbsDe(null), f.INV_UBS_SEM);
});
