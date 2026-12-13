// Segurança (13/12/2026): sem senha fixa no código, OPERADOR reconhecido
// só na Home/Central e regras TSI/RASTREL com validação de campos.
// Rodar: node --test tests/seguranca.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const index = ler('index.html');
const portal = ler('portal-home.html');
const PW = 'PASS' + 'WORD';

test('sem senhas fixas nem modais de senha na Qualidade', () => {
  for (const marca of ['DIAG_' + PW, 'MAP_' + PW, 'diag-modal-overlay', 'mapa-modal-overlay',
                       'checkDiagPw', 'checkMapaPw', 'toggleDiagPw', 'toggleMapaPw',
                       'diagUnlocked', 'mapaUnlocked']) {
    assert.ok(!index.includes(marca), 'não deveria existir: ' + marca);
  }
  // Diagnóstico/Mapa abrem direto: a proteção é login + perfil + regras.
  assert.ok(index.includes('function requestDiagAccess() { activateDiagTab(); }'));
  assert.ok(index.includes('function requestMapaAccess() { activateMapaTab(); }'));
});

test('OPERADOR entra só na Home/Central, sem dados da Qualidade', () => {
  assert.match(index, /PERFIS_LOGIN = \[[^\]]*'OPERADOR'\]/);
  assert.match(index, /OPERADOR:\s+\['inicio', 'lotes'\]/);
  assert.doesNotMatch(index, /PERFIS_QUALIDADE = \[[^\]]*'OPERADOR'\]/);
  assert.match(portal, /OPERADOR: \['q'\]/);
});

test('regras TSI validam campos e quantidade positiva', () => {
  const r = ler('integracao/tsi.rules');
  for (const marca of ['camposProduto()', 'camposReceita()', 'camposOrdem()', 'camposMov()',
                       'request.resource.data.quantidade > 0', 'affectedKeys().hasOnly']) {
    assert.ok(r.includes(marca), 'faltou nas regras TSI: ' + marca);
  }
  assert.ok(!r.includes('allow create, update: if opera();'));
});

test('regras RASTREL restringem mapa/ aos três documentos da tela', () => {
  const r = ler('integracao/rastrel.rules');
  assert.ok(r.includes("doc in ['fisico', 'filas', 'estado']"));
  assert.ok(r.includes('camposMapa(doc)'));
  assert.ok(!/match \/mapa\/\{doc\} \{[^}]*allow create, update: if opera\(\);/.test(r));
});

test('sem segredos óbvios versionados (apiKey pública do Firebase não é segredo)', () => {
  const arquivos = ['index.html', 'portal-home.html', 'tsi/index.html', 'rastrel/index.html'];
  const padroes = [/BEGIN [A-Z ]*PRIVATE KEY/, /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/,
                   /AKIA[0-9A-Z]{16}/, /xox[baprs]-[A-Za-z0-9-]{10,}/];
  for (const a of arquivos) {
    const txt = ler(a);
    for (const p of padroes) assert.ok(!p.test(txt), a + ' contém padrão de segredo: ' + p);
  }
});
