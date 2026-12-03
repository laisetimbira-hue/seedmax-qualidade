// Tela Inverno › Lotes Detalhados: coluna TZ (%) ao lado de Vigor (sem navegador).
// Rodar: node --test tests/tela-tz-inverno.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function carregar() {
  const ini = html.indexOf('function invBenefEsc(v)');
  const fim = html.indexOf('// ---- Origem de cada linha do Beneficiamento');
  const a = html.indexOf('// Resultados laboratoriais do Inverno na mesma linha');
  const b = html.indexOf('// -------- LOTES DETALHADOS --------');
  assert.ok(ini > 0 && fim > ini && a > 0 && b > a);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(ini, fim) + '\n' + html.slice(a, b) +
    '\nthis.f = { invAnaliseTzCelula, invAnalisesOutras, invAnaliseCelula };', ctx);
  return ctx.f;
}

test('cabeçalho: uma única coluna TZ (%) logo depois de Vigor na tabela de Inverno', () => {
  const ini = html.indexOf('<div class="page" id="page-inverno-lotes">');
  const thead = html.slice(ini, html.indexOf('</thead>', ini));
  assert.equal((thead.match(/TZ \(%\)/g) || []).length, 1);
  assert.match(thead, /<th class="num">Vigor<\/th><th class="num">TZ \(%\)<\/th><th class="num">PMS \(g\)<\/th><th class="num">PH<\/th><th>Outras análises<\/th>/);
  const nTh = (thead.match(/<th[\s>]/g) || []).length;
  assert.equal(nTh, 14);
  assert.match(html, /<td colspan="14"[^>]*>Nenhum lote de Inverno registrado ainda/);
});

test('mostra o percentual da planilha sem recalcular e — quando não há resultado', () => {
  const f = carregar();
  assert.ok(f.invAnaliseTzCelula({ analises: { 'TETRAZOLIO VIABILIDADE': 91 } }).includes('>91%<'));
  assert.ok(f.invAnaliseTzCelula({ analises: { 'TETRAZÓLIO VIABILIDADE': 87.5 } }).includes('>87,5%<'));
  assert.ok(f.invAnaliseTzCelula({ analises: { 'TETRAZOLIO VIABILIDADE': '89%' } }).includes('>89%<'));
  assert.equal(f.invAnaliseTzCelula({ analises: {} }), '—');
  assert.equal(f.invAnaliseTzCelula({}), '—');
  assert.equal(f.invAnaliseTzCelula({ analises: { 'TETRAZOLIO VIABILIDADE': '' } }), '—');
});

test('TZ não se repete em Outras análises da tabela, mas continua nas outras telas', () => {
  const f = carregar();
  const l = { analises: { 'OFICIAL VIGOR': 88, 'TETRAZOLIO VIABILIDADE': 91, 'PUREZA %': 99 } };
  const comTz = f.invAnalisesOutras(l, ['tz']);
  assert.ok(!comTz.includes('TETRAZOLIO'));
  assert.ok(comTz.includes('PUREZA %'));
  assert.ok(f.invAnalisesOutras(l).includes('TETRAZOLIO VIABILIDADE'));   // demais tabelas sem alteração
  assert.equal(f.invAnalisesOutras({ analises: { 'TETRAZOLIO VIABILIDADE': 91 } }, ['tz']), '—');
  assert.ok(f.invAnaliseCelula(l, 'vigor').includes('88'));               // Vigor preservado
});

test('bloco do dashboard continua com sintaxe válida', () => {
  const blocos = [...html.matchAll(/<script type="text\/seedmax-app">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const bloco = blocos.find(b => b.includes('function invAnaliseTzCelula('));
  assert.ok(bloco);
  assert.doesNotThrow(() => new vm.Script(bloco));
});
