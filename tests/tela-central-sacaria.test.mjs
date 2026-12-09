// Central de Lotes: bloco "Sacaria (SC)" no detalhe do lote (sem navegador). Dados FICTÍCIOS.
// Rodar: node --test tests/tela-central-sacaria.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const trecho = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const ctx = {}; vm.createContext(ctx);
vm.runInContext(trecho('const CENTRAL_SIT_CLASSE = {', 'function clSafraNome(v)') + 'function clSafraNome(v){ return v; }\n' +
  trecho('function clSecoesLote(x) {', 'function abrirLoteCentral(') + '\nthis.f = clSecoesLote;', ctx);
const et = { estado: 'PENDENTE', texto: '' };
const base = (x) => ({ lotId: 'SOJA2526_26S700A', lotCode: '26S700A', situacao: 'PRONTO', crop: 'SOJA2526', _n: { DIVERGENCIA: 0, AVISO: 0, PENDENCIA: 0 },
  etapas: { qualidade: et, tsi: et, rastrel: et, expedicao: et }, divergencias: [], rastrelStatus: 'SEM BAGS', tsiStatus: 'SEM ORDEM COM LOTE', ...x });

test('lote com sacas: pilhas, paletes, saldo, saídas por destino e OCs', () => {
  const { secR } = ctx.f(base({ sacaria: { pilhas: 1, paletes: 2, esgotadas: 1, emEstoqueSC: 34, entradaSC: 46, saidasSC: { 'Expedição': 9, 'Indústria': 3 },
    expedidoSC: 9, industriaSC: 3, estornadoSC: 2, correcoes: 1, ocs: ['9901', '9902'], cultivares: { ZEUS: 3 }, tratamentos: { '—': 3 }, lotIdPresumido: false } }));
  assert.match(secR, /Nenhum bag deste lote no RASTREL/);
  assert.match(secR, /Sacaria \(SC\)/);
  assert.match(secR, /Paletes NFC<\/div><div class="v">2</);
  assert.match(secR, /Em estoque<\/div><div class="v">34 SC</);
  assert.match(secR, /Expedidas<\/div><div class="v">9 SC/);
  assert.match(secR, /Saídas por destino<\/div><div class="v">Expedição \(9 SC\), Indústria \(3 SC\)/);
  assert.match(secR, /OCs<\/div><div class="v">9901, 9902/);
  assert.match(secR, /Cultivar nas sacas<\/div><div class="v">ZEUS \(3\)/);
  assert.match(secR, /1 correção\(ões\)/);
  assert.doesNotMatch(secR, /safra foi presumida/);
});

test('safra presumida avisada; lote sem sacas não mostra o bloco', () => {
  const s = ctx.f(base({ sacaria: { pilhas: 1, paletes: 0, esgotadas: 0, emEstoqueSC: 6, entradaSC: 6, saidasSC: {}, expedidoSC: 0, industriaSC: 0,
    estornadoSC: 0, correcoes: 0, ocs: [], cultivares: {}, tratamentos: {}, lotIdPresumido: true } })).secR;
  assert.match(s, /safra foi presumida pela espécie/);
  assert.match(s, /OCs<\/div><div class="v">—/);
  assert.doesNotMatch(ctx.f(base({})).secR, /Sacaria/);
});
