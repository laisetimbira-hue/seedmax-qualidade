// RASTREL: cancelar OC grava status 'cancelado' (nada se apaga) e bloqueia OC com movimentação — regras puras.
// Rodar: node --test tests/rastrel-cancelar-oc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const a = html.indexOf('/* RASTREL_CANCELAR_OC_V1'), b = html.indexOf('/* /RASTREL_CANCELAR_OC_V1 */');
assert.ok(a > 0 && b > a);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(html.slice(a, b) + '\nthis.F={bloqueioCancelarOC,dadosCancelamentoOC};', ctx);
const F = ctx.F;
const plain = o => JSON.parse(JSON.stringify(o));

test('OC aguardando ou em conferência, sem vínculo, pode ser cancelada', () => {
  assert.equal(F.bloqueioCancelarOC({ status: 'aguardando' }, {}), '');
  assert.equal(F.bloqueioCancelarOC({ status: 'conferindo', itens_esperados: [] }, { itens: 0, movs: 0, bags: 0 }), '');
});

test('bloqueia OC inexistente, já encerrada ou com movimentação', () => {
  assert.match(F.bloqueioCancelarOC(null), /não encontrada/);
  for (const st of ['cancelado', 'expedido', 'estornado', 'divergencia']) assert.match(F.bloqueioCancelarOC({ status: st }), new RegExp('está ' + st));
  assert.match(F.bloqueioCancelarOC({ status: 'conferindo', sc_total_carregado: 3 }), /3 SC carregadas.*Estorne/);
  assert.equal(F.bloqueioCancelarOC({ status: 'conferindo', sc_total_carregado: 0 }), '');   // sacas já estornadas
  assert.match(F.bloqueioCancelarOC({ status: 'conferindo' }, { itens: 2 }), /2 bag\(s\) conferido/);
  assert.match(F.bloqueioCancelarOC({ status: 'aguardando' }, { movs: 1 }), /movimentação/);
  assert.match(F.bloqueioCancelarOC({ status: 'aguardando' }, { bags: 1 }), /expedido/);
});

test('cancelamento guarda motivo, autor, origem e status anterior', () => {
  const d = plain(F.dadosCancelamentoOC({ status: 'conferindo' }, '  OC duplicada  ', { nome: 'Ana', email: 'a@x', uid: 'u1' }, 'TS', 'conferencia'));
  assert.deepEqual(d, { status: 'cancelado', status_antes_cancelamento: 'conferindo',
    cancelamento: { motivo: 'OC duplicada', origem: 'conferencia', em: 'TS', por: { nome: 'Ana', email: 'a@x', uid: 'u1' } } });
});

test('"Cancelar" da conferência não é mais só limpeza de tela', () => {
  assert.match(html, /async function cancelarConferencia\(\)\{\s*if\(!pedidoAtivo\) return;\s*await cancelarOC\(pedidoAtivo\.id, pedidoAtivo\.numero, 'conferencia'\);/);
  assert.equal((html.match(/function cancelarConferencia/g) || []).length, 1);
  assert.doesNotMatch(html, /Cancelar e descartar conferência/);
  assert.doesNotMatch(html, /\.collection\('pedidos_carga'\)[^;\n]*\.delete\(\)/);   // OC nunca é apagada por estes botões
  // conferência guardada no aparelho é conferida no Firebase ao abrir o app e a Expedição
  assert.match(html, /if\(await descartarOCLocalSeEncerrada\(\)\) return;\s*await restaurarProgressoConferencia/);
  assert.match(html, /if\(pedidoAtivo && db\) descartarOCLocalSeEncerrada\(\);/);
});
