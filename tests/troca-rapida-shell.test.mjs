// Troca rápida entre módulos (14/12/2026): o shell mantém TSI e RASTREL
// vivos em iframes após a 1ª abertura; trocar só mostra/oculta.
// Rodar: node --test tests/troca-rapida-shell.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const portal = ler('portal-home.html');
const tsi = ler('tsi/index.html');
const rastrel = ler('rastrel/index.html');
const shell = ler('portal/shell-modulos.js');
const workflow = ler('.github/workflows/publicar-seedmax-firebase.yml');

test('portal, TSI e RASTREL incluem o shell; Qualidade fica fora nesta etapa', () => {
  const tag = '<script defer src="/portal/shell-modulos.js"></script>';
  assert.ok(portal.includes(tag));
  assert.ok(tsi.includes(tag));
  assert.ok(rastrel.includes(tag));
  assert.ok(!ler('index.html').includes('shell-modulos'));
});

test('shell só intercepta TSI/RASTREL sem parâmetros (deep link NFC abre direto)', () => {
  assert.ok(shell.includes("var MODS = { '/tsi/': 'tsi', '/rastrel/': 'rastrel' };"));
  assert.ok(shell.includes('function semParametros(u) { return !u.search; }'));
  assert.ok(shell.includes('!semParametros(u)'));
});

test('pré-carga só do RASTREL e só com cartão visível após filtro de perfil', () => {
  assert.ok(shell.includes("document.getElementById('portal-modulos')"));
  assert.ok(shell.includes('if (!c || c.hidden) return [];'));
  assert.ok(shell.includes("c.querySelector('.card.r')"));
  assert.ok(shell.includes('cartao && !cartao.hidden'));
  assert.ok(!shell.includes('hub-cards'));
  // TSI fora da pré-carga: abre só no clique
  assert.ok(!shell.includes("['/tsi/', '/rastrel/']"));
});

test('logout derruba os iframes e voltar ao portal não encerra sessão', () => {
  assert.ok(shell.includes('function descartarTudo()'));
  assert.ok(shell.includes('else descartarTudo();'));
  assert.ok(shell.includes("sessionStorage.getItem('seedmax:sair')"));
  assert.ok(shell.includes('shell.ir(u.pathname'));
});

test('iframe permite NFC e o shell não toca em Firebase/dados', () => {
  assert.ok(shell.includes("f.setAttribute('allow', 'nfc;"));
  assert.ok(!shell.includes('firestore'));
  assert.ok(!shell.includes('signIn'));
});

test('publicação usa o shell do repo e preserva a ponte do Hosting', () => {
  assert.ok(workflow.includes('cp portal/shell-modulos.js .hosting-public/portal/shell-modulos.js'));
  assert.ok(workflow.includes('ponte/ponte-entrada.js'));
  assert.ok(workflow.includes('ponte/ponte-sair.js'));
  // shell não é mais baixado do Hosting (vem do repo); pacote segue com 16 arquivos
  assert.ok(!workflow.includes('            portal/shell-modulos.js\n          )'));
  assert.ok(workflow.includes('-eq 16'));
});
