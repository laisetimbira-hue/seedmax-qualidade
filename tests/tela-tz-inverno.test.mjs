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
    '\nthis.f = { invAnaliseTzCelula, invAnalisesOutras, invAnaliseCelula, invVigorCelula };', ctx);
  return ctx.f;
}

test('cabeçalho: uma única coluna TZ (%) logo depois de Vigor na tabela de Inverno', () => {
  const ini = html.indexOf('<div class="page" id="page-inverno-lotes">');
  const thead = html.slice(ini, html.indexOf('</thead>', ini));
  assert.equal((thead.match(/TZ \(%\)/g) || []).length, 1);
  assert.match(thead, /<th class="num">Vigor<\/th><th class="num col-hide-mobile">TZ \(%\)<\/th><th class="num col-hide-mobile">PMS \(g\)<\/th><th class="num col-hide-mobile">PH<\/th>/);
  const nTh = (thead.match(/<th[\s>]/g) || []).length;
  assert.equal(nTh, 12);   // tabela compacta: outras análises, data e parecer em "Ver detalhes"
  assert.match(html, /<td colspan="12"[^>]*>Nenhum lote de Inverno registrado ainda/);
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

test('célula formatada como % na planilha (0,91) aparece como 91%; sem marca, valor como está', () => {
  const f = carregar();
  const k = 'TETRAZOLIO VIABILIDADE';
  assert.ok(f.invAnaliseTzCelula({ analises: { [k]: 0.91 }, analises_pct: [k] }).includes('>91%<'));
  assert.ok(f.invAnaliseTzCelula({ analises: { [k]: 0.875 }, analises_pct: [k] }).includes('>87,5%<'));
  assert.ok(f.invAnaliseTzCelula({ analises: { [k]: 1 }, analises_pct: [k] }).includes('>100%<'));
  assert.ok(f.invAnaliseTzCelula({ analises: { [k]: 0.9123 }, analises_pct: [k] }).includes('>91,23%<'));
  assert.ok(f.invAnaliseTzCelula({ analises: { [k]: 91 } }).includes('>91%<'));          // 0–100: sem conversão
  assert.ok(f.invAnaliseTzCelula({ analises: { [k]: 1 } }).includes('>1%<'));            // sem marca nunca converte
  assert.ok(f.invAnaliseTzCelula({ analises: { [k]: '91%' }, analises_pct: [k] }).includes('>91%<'));
  const l = { analises: { [k]: 0.91 }, analises_pct: [k] };
  f.invAnaliseTzCelula(l);
  assert.equal(l.analises[k], 0.91);                                                      // valor real intacto
});

test('TZ não se repete em Outras análises da tabela, mas continua nas outras telas', () => {
  const f = carregar();
  const l = { analises: { 'OFICIAL VIGOR': 88, 'TETRAZOLIO VIABILIDADE': 91, 'PUREZA %': 99 } };
  const comTz = f.invAnalisesOutras(l, ['tz']);
  assert.ok(!comTz.includes('TETRAZOLIO'));
  assert.ok(comTz.includes('PUREZA %'));
  assert.ok(f.invAnalisesOutras(l).includes('TETRAZOLIO VIABILIDADE'));   // demais tabelas sem alteração
  assert.equal(f.invAnalisesOutras({ analises: { 'TETRAZOLIO VIABILIDADE': 91 } }, ['tz']), '—');
  assert.ok(f.invVigorCelula(l).includes('88'));               // Vigor preservado
});

test('bloco do dashboard continua com sintaxe válida', () => {
  const blocos = [...html.matchAll(/<script type="text\/seedmax-app">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const bloco = blocos.find(b => b.includes('function invAnaliseTzCelula('));
  assert.ok(bloco);
  assert.doesNotThrow(() => new vm.Script(bloco));
});
