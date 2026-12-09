// RASTREL › Carregamento de sacas (SC) por OC importada: regras puras — sem navegador.
// OC, cultivares e lotes FICTÍCIOS. Rodar: node --test tests/rastrel-carregar-sc-oc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 8;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const trecho = (a, b) => { const i = pagina.indexOf(a), j = pagina.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return pagina.slice(i, j); };
const F = (() => { const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('/* RASTREL_IMPORTAR_OC_V1', '/* /RASTREL_IMPORTAR_OC_V1 */') + trecho('/* RASTREL_SACARIA_V1', '/* /RASTREL_SACARIA_V1 */') +
    trecho('/* RASTREL_CARREGAR_SC_OC_V1 —', '/* /RASTREL_CARREGAR_SC_OC_V1 */') +
    '\nthis.f={chavesCultivarOC,itensSCdaOC,progressoSCdaOC,conclusaoSCdaOC,sacariaServeItemOC,motivoSemCarregarSC,dadosCarregarSC,textoFaltaSC};', ctx); return ctx.f; })();
const plain = o => JSON.parse(JSON.stringify(o));
const U = { nome: 'Maria Op', email: 'm@x', uid: 'op' };

const item = (pedido, cultivar, tsi, qtd, emb, tipo) => ({ pedido, cultivar, cultivar_chaves: F.chavesCultivarOC(cultivar), tsi, quantidade: qtd, embalagem: emb, embalagem_tipo: tipo });
const OC = (x = {}) => ({ numero_pedido: '9901', status: 'conferindo', itens_oc: [
  item('1001', 'C2605E', 'TSI A.', 2, '5,0M', 'BB'),
  item('1004', '95Y95IPRO (ZEUS)', '', 10, '125K', 'SC'),
  item('1005', 'TBIO FICTICIO', 'TSI A', 5, '125K', 'SC'),
], ...x });
const pilha = (x = {}) => ({ id: 'S1', tipo: 'pilha', lote: '26S700A', cultivar: 'ZEUS', tratamento: '', armazem: 'A3', bloco: 'A3B1', fila: 1, saldo_sc: 8, status: 'em_estoque', ...x });

test('itens SC da OC: chave é a posição em itens_oc; big bag fica de fora', () => {
  assert.deepEqual(F.itensSCdaOC(OC()).map(i => [i.chave, i.pedido]), [['1', '1004'], ['2', '1005']]);
  assert.deepEqual(plain(F.progressoSCdaOC(OC({ sc_carregado: { 1: 4 } })).map(i => [i.chave, i.carregado, i.falta])), [['1', 4, 6], ['2', 0, 5]]);
  assert.equal(F.conclusaoSCdaOC({ numero_pedido: '1', itens_oc: [item('1', 'X1', '', 3, '5,0M', 'BB')] }).temSC, false);
  assert.equal(F.conclusaoSCdaOC(null).ok, true);
});

test('conclusão: só fecha com todas as sacas carregadas, nem a menos nem a mais', () => {
  let c = F.conclusaoSCdaOC(OC({ sc_carregado: { 1: 10 } }));
  assert.equal(c.ok, false); assert.deepEqual(c.faltando.map(i => [i.pedido_ag, i.falta]), [['1005', 5]]);
  assert.match(F.textoFaltaSC(c), /Sacas faltando:\n• TBIO FICTICIO \(TSI A\): 5 SC/);
  c = F.conclusaoSCdaOC(OC({ sc_carregado: { 1: 10, 2: 5 } }));
  assert.equal(c.ok, true); assert.equal(c.total, 15); assert.equal(F.textoFaltaSC(c), '');
  c = F.conclusaoSCdaOC(OC({ sc_carregado: { 1: 11, 2: 5 } }));            // só ADMIN chegaria aqui (correção)
  assert.equal(c.ok, false); assert.match(F.textoFaltaSC(c), /em excesso:\n• 95Y95IPRO \(ZEUS\): 1 SC a mais/);
});

test('pilha/palete precisa ser da mesma cultivar (código ou nome) e do mesmo TSI', () => {
  const [zeus, tbio] = F.itensSCdaOC(OC());
  assert.equal(F.sacariaServeItemOC(zeus, pilha()), true);                               // nome comercial
  assert.equal(F.sacariaServeItemOC(zeus, pilha({ cultivar: '95Y95IPRO' })), true);       // código
  assert.equal(F.sacariaServeItemOC(zeus, pilha({ tratamento: 'TSI A' })), false);        // item sem TSI
  assert.equal(F.sacariaServeItemOC(tbio, pilha({ cultivar: 'TBIO FICTICIO', tratamento: 'TSI A.' })), true);
  assert.equal(F.sacariaServeItemOC(tbio, pilha({ cultivar: 'TBIO FICTICIO', tratamento: 'TSI B+L' })), false);
  assert.equal(F.sacariaServeItemOC(tbio, pilha({ cultivar: 'OUTRA 123X', tratamento: 'TSI A' })), false);
  assert.equal(F.sacariaServeItemOC(tbio, pilha({ cultivar: 'TBIO OUTRA', tratamento: 'TSI A' })), false);   // nome sem código: todos os termos
});

test('motivos para não carregar', () => {
  const oc = OC({ sc_carregado: { 1: 4 } });
  assert.equal(F.motivoSemCarregarSC(oc, '1', pilha(), 6), '');
  assert.match(F.motivoSemCarregarSC(OC({ status: 'expedido' }), '1', pilha(), 1), /está expedido/);
  assert.match(F.motivoSemCarregarSC(oc, '0', pilha(), 1), /item de sacas não encontrado/);   // item 0 é big bag
  assert.match(F.motivoSemCarregarSC(oc, '7', pilha(), 1), /item de sacas não encontrado/);
  assert.match(F.motivoSemCarregarSC(oc, '1', pilha({ status: 'esgotado', saldo_sc: 0 }), 1), /esgotado/);
  assert.match(F.motivoSemCarregarSC(oc, '1', pilha({ cultivar: 'OUTRA 123X' }), 1), /é OUTRA 123X · sem TSI, e o item pede 95Y95IPRO \(ZEUS\) · sem TSI/);
  assert.match(F.motivoSemCarregarSC(oc, '1', pilha(), 0), /quantidade inválida/);
  assert.match(F.motivoSemCarregarSC(oc, '1', pilha(), 2.5), /quantidade inválida/);
  assert.match(F.motivoSemCarregarSC(oc, '1', pilha({ saldo_sc: 3 }), 4), /maior que o saldo .*3 SC/);
  assert.match(F.motivoSemCarregarSC(oc, '1', pilha({ saldo_sc: 40 }), 7), /maior que o que falta .*6 SC/);
});

test('gravação: saída da pilha, registro com OC/item e contador da OC sobem a mesma quantidade', () => {
  const oc = OC({ sc_carregado: { 1: 4 }, sc_total_carregado: 4 });
  const x = F.dadosCarregarSC(oc, 'oc-9901', '1', pilha({ tipo: 'palete', epc: 'PAL1' }), 3, U, 'TS', 'M9', 'baia 2');
  assert.deepEqual(plain(x.upd), { saldo_sc: 5, status: 'em_estoque', atualizado_em: 'TS', ultimo_mov: 'M9' });
  assert.equal(x.mov.tipo, 'saida'); assert.equal(x.mov.qtd_sc, 3); assert.equal(x.mov.destino, 'Expedição');
  assert.equal(x.mov.oc_id, 'oc-9901'); assert.equal(x.mov.oc_item, '1'); assert.equal(x.mov.numero_oc, '9901'); assert.equal(x.mov.epc, 'PAL1');
  assert.equal(x.mov.saldo_antes, 8); assert.equal(x.mov.saldo_depois, 5); assert.equal(x.mov.obs, 'baia 2');
  assert.deepEqual(plain(x.oc), { 'sc_carregado.1': 7, sc_total_carregado: 7, ultimo_mov_sc: 'M9', atualizado_em: 'TS' });
  const y = F.dadosCarregarSC(OC(), 'oc-9901', '2', pilha({ saldo_sc: 5 }), 5, U, 'TS', 'M10', '');
  assert.equal(y.upd.status, 'esgotado');
  assert.deepEqual(plain(y.oc), { 'sc_carregado.2': 5, sc_total_carregado: 5, ultimo_mov_sc: 'M10', atualizado_em: 'TS' });
});
