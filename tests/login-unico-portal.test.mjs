// Login único (13/12/2026): a única tela de login é a do portal (/).
// Módulo aberto sem sessão redireciona ao portal com retorno, sem mostrar
// formulário próprio; TSI/RASTREL aguardam a ponte antes de redirecionar.
// Rodar: node --test tests/login-unico-portal.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const qualidade = ler('index.html');
const portal = ler('portal-home.html');
const tsi = ler('tsi/index.html');
const rastrel = ler('rastrel/index.html');

test('Qualidade sem sessão do portal redireciona ao portal, sem formulário próprio', () => {
  assert.ok(qualidade.includes('function smIrAoPortal(motivo)'));
  assert.ok(qualidade.includes("sessionStorage.setItem('seedmax-login-retorno', location.pathname + location.search)"));
  assert.ok(qualidade.includes("location.replace('/');"));
  // o ramo sem usuário não mostra mais o formulário (exceto emulador local)
  const ramo = qualidade.slice(qualidade.indexOf('smAuth.onAuthStateChanged'));
  assert.ok(ramo.includes('SM_MODO_EMULADOR'));
  assert.ok(ramo.includes('smIrAoPortal(null)'));
  // mensagens de sem acesso vão para o portal, não somem no redirecionamento
  assert.ok(qualidade.includes("smIrAoPortal(perfil ? 'Sua conta está desativada."));
  assert.ok(qualidade.includes("smIrAoPortal('Seu perfil ('"));
});

test('logout e sessão encerrada voltam ao portal', () => {
  assert.ok(!qualidade.includes('location.replace(location.pathname)'));
  assert.ok(!rastrel.includes('location.reload(); return; } // saiu'));
});

test('TSI aguarda a ponte e só então redireciona ao portal com retorno', () => {
  assert.ok(tsi.includes('function tsiAguardarPonteOuPortal()'));
  assert.ok(tsi.includes('Verificando sessão do Portal SEEDMAX'));
  assert.ok(tsi.includes('if (auth.currentUser) return;'));
  assert.ok(tsi.includes("sessionStorage.setItem('seedmax-login-retorno', location.pathname + location.search)"));
  // sessão própria válida cancela o redirecionamento
  assert.ok(tsi.includes('clearTimeout(tsiTimerPortal);'));
  // o ramo sem usuário não exibe o formulário direto
  assert.ok(!tsi.includes("document.getElementById('login-screen').style.display = 'flex';\n  }"));
});

test('RASTREL aguarda a ponte, preserva o deep link NFC e não desloga ninguém', () => {
  assert.ok(rastrel.includes('loginAguardandoPortal'));
  assert.ok(rastrel.includes('if (rastrelAuth && rastrelAuth.currentUser) return;'));
  // retorno inclui a query (?bag=...) para não perder o bag aberto
  assert.ok(rastrel.includes("sessionStorage.setItem('seedmax-login-retorno', location.pathname + location.search)"));
  assert.ok(rastrel.includes('clearTimeout(rastrelTimerPortal);'));
});

test('portal mostra o motivo e devolve ao módulo só com retorno interno e perfil', () => {
  assert.ok(portal.includes("sessionStorage.getItem('seedmax-login-motivo')"));
  assert.ok(portal.includes('function retornoSeguro(role)'));
  assert.ok(portal.includes("retorno.startsWith('/qualidade/')"));
  assert.ok(portal.includes("retorno.startsWith('/tsi/')"));
  assert.ok(portal.includes("retorno.startsWith('/rastrel/')"));
  assert.ok(portal.includes('permissoes[role].includes(modulo)'));
  assert.ok(portal.includes("retorno.includes('://')"));
});
