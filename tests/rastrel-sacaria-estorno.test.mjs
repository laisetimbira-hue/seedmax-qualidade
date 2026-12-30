// RASTREL › Estorno e correção de sacaria (só ADMIN): regras puras — sem navegador.
// Dados FICTÍCIOS. Rodar: node --test tests/rastrel-sacaria-estorno.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 8;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const trecho = (a, b) => { const i = pagina.indexOf(a), j = pagina.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return pagina.slice(i, j); };
const F = (() => { const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('/* RASTREL_SACARIA_V1', '/* /RASTREL_SACARIA_V1 */') + trecho('/* RASTREL_PENEIRA_PILHA_V1 —', '/* /RASTREL_PENEIRA_PILHA_V1 */') + trecho('/* RASTREL_SACARIA_ESTORNO_V1', '/* /RASTREL_SACARIA_ESTORNO_V1 */') +
    '\nthis.f={idEstornoSac,saidasEstornadas,motivoSemEstornoSac,dadosEstornoSaidaSac,motivoSemCorrecaoSac,dadosCorrecaoSac};', ctx); return ctx.f; })();
const plain = o => JSON.parse(JSON.stringify(o));
const U = { nome: 'Ana Admin', email: 'a@x', uid: 'adm' };
const S = (x = {}) => ({ id: 'P1', tipo: 'pilha', lote: '26S700A', cultivar: 'ZEUS', categoria: 'S1', peneira: '', tratamento: '', armazem: 'A3', bloco: 'A3B1', fila: 1, saldo_sc: 5, status: 'em_estoque', ...x });
const SAIDA = (x = {}) => ({ id: 'M7', tipo: 'saida', sacaria_id: 'P1', qtd_sc: 3, destino: 'Expedição', ...x });

test('estorno: só ADMIN, só saída desta pilha, uma vez só e com motivo', () => {
  assert.equal(F.idEstornoSac('M7'), 'estorno-M7');
  assert.equal(F.motivoSemEstornoSac('ADMIN', S(), SAIDA(), false, 'voltou'), '');
  assert.match(F.motivoSemEstornoSac('OPERADOR', S(), SAIDA(), false, 'x'), /somente ADMIN/);
  assert.match(F.motivoSemEstornoSac('ADMIN', S(), SAIDA({ tipo: 'entrada' }), false, 'x'), /só uma saída/);
  assert.match(F.motivoSemEstornoSac('ADMIN', S(), SAIDA({ sacaria_id: 'P2' }), false, 'x'), /não é desta/);
  assert.match(F.motivoSemEstornoSac('ADMIN', S(), SAIDA(), true, 'x'), /já foi estornada/);
  assert.match(F.motivoSemEstornoSac('ADMIN', S(), SAIDA(), false, '  '), /motivo/);
  assert.deepEqual([...F.saidasEstornadas([{ tipo: 'estorno', estorna_mov: 'M7' }, { tipo: 'saida' }])], ['M7']);
});

test('estorno devolve a quantidade da saída; palete esgotado volta ao estoque com a tag', () => {
  const x = F.dadosEstornoSaidaSac(S({ tipo: 'palete', epc: 'PAL1', saldo_sc: 0, status: 'esgotado' }), SAIDA(), ' voltou ', U, 'TS', null);
  assert.equal(x.id, 'estorno-M7');
  assert.deepEqual(plain(x.upd), { saldo_sc: 3, status: 'em_estoque', atualizado_em: 'TS', ultimo_mov: 'estorno-M7' });
  assert.equal(x.mov.tipo, 'estorno'); assert.equal(x.mov.estorna_mov, 'M7'); assert.equal(x.mov.qtd_sc, 3);
  assert.equal(x.mov.saldo_antes, 0); assert.equal(x.mov.saldo_depois, 3); assert.equal(x.mov.motivo, 'voltou'); assert.equal(x.mov.epc, 'PAL1');
  assert.equal(x.oc, null); assert.ok(!('oc_id' in x.mov));
});

test('estorno de carregamento de OC baixa o contador do item e o total', () => {
  const oc = { sc_carregado: { 1: 10, 2: 5 }, sc_total_carregado: 15 };
  const x = F.dadosEstornoSaidaSac(S(), SAIDA({ oc_id: 'oc-9901', oc_item: '1', numero_oc: '9901', qtd_sc: 4 }), 'errado', U, 'TS', oc);
  assert.deepEqual(plain(x.oc), { 'sc_carregado.1': 6, sc_total_carregado: 11, ultimo_mov_sc: 'estorno-M7', atualizado_em: 'TS' });
  assert.equal(x.mov.estorno_oc_id, 'oc-9901'); assert.equal(x.mov.estorno_oc_item, '1'); assert.equal(x.mov.numero_oc, '9901');
  assert.ok(!('oc_id' in x.mov));                                    // registro com oc_id é só de saída
});

test('correção: saldo contado e identificação, com motivo; registra de/para', () => {
  const d = (x = {}) => ({ saldo: '5', lote: '26S700A', cultivar: 'ZEUS', categoria: 'S1', peneira: '', tratamento: '', motivo: 'inventário', ...x });
  assert.match(F.motivoSemCorrecaoSac('OPERADOR', S(), d({ saldo: '4' })), /somente ADMIN/);
  assert.match(F.motivoSemCorrecaoSac('ADMIN', S(), d()), /nada foi alterado/);
  assert.match(F.motivoSemCorrecaoSac('ADMIN', S(), d({ saldo: '-1' })), /saldo/);
  assert.match(F.motivoSemCorrecaoSac('ADMIN', S(), d({ saldo: '4', motivo: '' })), /motivo/);
  assert.match(F.motivoSemCorrecaoSac('ADMIN', S(), d({ lote: ' ' })), /não podem ficar vazios/);
  let x = F.dadosCorrecaoSac(S(), d({ saldo: '2' }), U, 'TS', 'M9');
  assert.deepEqual(plain(x.upd), { saldo_sc: 2, status: 'em_estoque', atualizado_em: 'TS', ultimo_mov: 'M9' });
  assert.equal(x.mov.tipo, 'correcao'); assert.equal(x.mov.qtd_sc, 3); assert.ok(!('correcao_de' in x.mov));
  x = F.dadosCorrecaoSac(S(), d({ saldo: '8', lote: '26s700b', tratamento: 'TSI A' }), U, 'TS', 'M10');
  assert.equal(x.upd.lote, '26S700B'); assert.equal(x.upd.tratamento, 'TSI A'); assert.equal(x.upd.tsi, true); assert.equal(x.mov.qtd_sc, 3);
  assert.deepEqual(plain(x.mov.correcao_de), { lote: '26S700A', tratamento: '' });
  assert.deepEqual(plain(x.mov.correcao_para), { lote: '26S700B', tratamento: 'TSI A' });
  assert.equal(F.dadosCorrecaoSac(S(), d({ saldo: '0' }), U, 'TS', 'M11').upd.status, 'esgotado');
});
