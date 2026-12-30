// RASTREL › Palete de sacaria com tag NFC: regras puras — sem navegador.
// Rodar: node --test tests/rastrel-palete-nfc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 8, fim = html.indexOf('"', ini);
const pagina = html.slice(0, ini) + html.slice(fim);
const mapa = html.slice(ini, fim).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const trecho = (txt, a, b) => { const i = txt.indexOf(a), j = txt.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return txt.slice(i, j); };
const F = (() => { const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho(pagina, '/* RASTREL_SACARIA_V1', '/* /RASTREL_SACARIA_V1 */') + trecho(pagina, '/* RASTREL_PENEIRA_PILHA_V1 —', '/* /RASTREL_PENEIRA_PILHA_V1 */') + trecho(pagina, '/* RASTREL_PALETE_NFC_V1', '/* /RASTREL_PALETE_NFC_V1 */') +
    '\nthis.f={normEpcPal,motivoTagIndisponivel,dadosNovoPalete,saidasPorOC,dadosSaidaSacaria};', ctx); return ctx.f; })();
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const M = (() => { const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho(app, '/* RASTREL_SACARIA_MAPA_V1', '/* /RASTREL_SACARIA_MAPA_V1 */') + '\nthis.f={pilhaDaSacaria};', ctx); return ctx.f; })();
const plain = o => JSON.parse(JSON.stringify(o));
const U = { nome: 'Maria Op', email: 'm@x', uid: 'op' };

test('tag: normaliza e recusa qualquer uso anterior (epcs, bag atual, bag substituído, outro palete)', () => {
  assert.equal(F.normEpcPal(' 04ecc770c1 '), '04ECC770C1');
  assert.equal(F.normEpcPal('url-26S35B.-04'), 'URL-26S35B.-04');      // tag com texto: hífen e ponto ficam
  assert.equal(F.motivoTagIndisponivel('04ECC770', {}), '');
  assert.match(F.motivoTagIndisponivel('', {}), /não lida/);
  assert.match(F.motivoTagIndisponivel('TAG1', { epcDoc: { bag_id: 'b1', numero_bag: '26S1-01' } }), /ao bag 26S1-01 — uma tag nunca é reutilizada/);
  assert.match(F.motivoTagIndisponivel('TAG1', { epcDoc: { palete_id: 'p1' } }), /a outro palete/);
  assert.match(F.motivoTagIndisponivel('TAG1', { bags: [{ numero_bag: '26S1-02' }] }), /bag 26S1-02/);
  assert.match(F.motivoTagIndisponivel('TAG1', { bagsAnterior: [{ numero_bag: '26S1-03' }] }), /substituída\) no bag 26S1-03/);
  assert.match(F.motivoTagIndisponivel('TAG1', { sacaria: [{ lote: '26S700A' }] }), /palete do lote 26S700A/);
});

test('palete grava sacaria tipo palete com a tag, entrada e registro da tag ligados', () => {
  const d = { armazem: 'Armazém 3', bloco: 'A3B1', filas: 1, fila: '1', cultivar: '95Y95IPRO', lote: '26s700a', categoria: 'S1', tratamento: '', especie: 'Soja', qtd: '40', obs: '' };
  const x = F.dadosNovoPalete(d, 'T1', U, 'TS', { sacaria: 'P1', mov: 'M1' });
  assert.equal(x.sacaria.tipo, 'palete'); assert.equal(x.sacaria.epc, 'T1'); assert.equal(x.sacaria.saldo_sc, 40); assert.equal(x.sacaria.unidade, 'SC');
  assert.equal(x.mov.tipo, 'entrada'); assert.equal(x.mov.epc, 'T1'); assert.equal(x.mov.sacaria_id, 'P1');
  assert.deepEqual(plain(x.epcDoc), { epc: 'T1', palete_id: 'P1', tipo: 'palete', lote: '26S700A', vinculado_em: 'TS', operador: 'Maria Op', operador_email: 'm@x', operador_uid: 'op' });
});

test('retirada vinculada à OC: 40 − 3 = 37, OC e tag no registro; totais por OC', () => {
  const s = { id: 'P1', tipo: 'palete', epc: 'T1', lote: 'L', cultivar: 'C', armazem: 'A', bloco: 'B', fila: 1, saldo_sc: 40, status: 'em_estoque' };
  const x = F.dadosSaidaSacaria(s, 3, 'Expedição', '', U, 'TS', 'M2', { numero_oc: ' 7899 ' });
  assert.equal(x.upd.saldo_sc, 37); assert.equal(x.mov.numero_oc, '7899'); assert.equal(x.mov.epc, 'T1');
  assert.ok(!('numero_oc' in F.dadosSaidaSacaria(s, 3, 'Tratamento', '', U, 'TS', 'M3', {}).mov));
  assert.deepEqual(plain(F.saidasPorOC([
    { tipo: 'saida', numero_oc: '7899', qtd_sc: 3 }, { tipo: 'saida', numero_oc: '7899', qtd_sc: 2 },
    { tipo: 'saida', numero_oc: '7900', qtd_sc: 5 }, { tipo: 'saida', qtd_sc: 1 }, { tipo: 'entrada', qtd_sc: 40 },
  ])), { 7899: 5, 7900: 5 });
});

test('mapa: palete aparece como sacaria marcada palete, com a tag', () => {
  const p = M.pilhaDaSacaria({ id: 'P1', tipo: 'palete', epc: 'T1', lote: 'L', cultivar: 'C', saldo_sc: 37, fila: 1 });
  assert.equal(p.sacaria, true); assert.equal(p.palete, true); assert.equal(p.epc, 'T1'); assert.equal(p.qtd, '37SC');
  assert.equal(M.pilhaDaSacaria({ id: 'S1', tipo: 'pilha', saldo_sc: 1 }).palete, false);
});
