// RASTREL: só bag NFC em estoque entra numa carga e é expedido — regras puras e ligação na tela.
// Rodar: node --test tests/rastrel-carga-disponivel.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const a = pagina.indexOf('/* RASTREL_CARGA_DISPONIVEL_V1'), b = pagina.indexOf('/* /RASTREL_CARGA_DISPONIVEL_V1 */');
assert.ok(a > 0 && b > a);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(pagina.slice(a, b) + '\nthis.F={motivoIndisponivelCarga,dadosExpedicaoBag};', ctx);
const F = ctx.F;
const plain = o => JSON.parse(JSON.stringify(o));
const bag = (x = {}) => ({ id: 'b1', numero_bag: '26S1A-01', lote: '26S1A', epc: 'E1', status: 'em_estoque', ...x });

test('disponível só com tag e em estoque', () => {
  assert.equal(F.motivoIndisponivelCarga(bag()), '');
  assert.equal(F.motivoIndisponivelCarga(bag({ status: 'expedido' })), 'não está em estoque (já expedido)');
  assert.equal(F.motivoIndisponivelCarga(bag({ status: 'expedido', expedicao: { numero_pedido: '7498' } })), 'não está em estoque (já expedido) na carga 7498');
  assert.equal(F.motivoIndisponivelCarga(bag({ status: 'industria' })), 'não está em estoque (destinado à indústria)');
  assert.equal(F.motivoIndisponivelCarga(bag({ status: 'aguardando_tag', epc: null })), 'sem tag vinculada');
  assert.equal(F.motivoIndisponivelCarga(bag({ status: 'outro' })), 'não está em estoque (status outro)');
  assert.equal(F.motivoIndisponivelCarga(null), 'bag não encontrado');
});

test('expedição grava a marca da carga no bag e a saída ligada à carga', () => {
  const d = F.dadosExpedicaoBag(bag(), { id: 'oc1', numero: '7500' }, { nome: 'Maria Op', email: 'm@x', uid: 'op' }, 'Cel 1', 'TS');
  assert.deepEqual(plain(d.bag), { status: 'expedido', atualizado_em: 'TS',
    expedicao: { pedido_id: 'oc1', numero_pedido: '7500', operador: 'Maria Op', operador_email: 'm@x', operador_uid: 'op', em: 'TS' } });
  assert.equal(d.mov.tipo_evento, 'saida_expedicao');
  assert.equal(d.mov.pedido_id, 'oc1');
  assert.equal(d.mov.status_anterior, 'em_estoque');
  assert.equal(d.mov.observacao, 'Expedido — pedido 7500');   // mesmo texto de antes (estorno e relatórios leem)
  assert.equal(d.mov.criado_em, 'TS');
  assert.equal(d.mov.operador, 'Maria Op');
});

test('tela: leitura por tag e por número recusam bag indisponível; confirmação numa transação', () => {
  const porTag = pagina.slice(pagina.indexOf('async function registrarBagNaCarga(epc)'), pagina.indexOf('async function registrarBagNaCarga_peloNumero'));
  const porNum = pagina.slice(pagina.indexOf('async function registrarBagNaCarga_peloNumero'), pagina.indexOf('function validarConclusaoConferencia'));
  for (const f of [porTag, porNum]) {
    const i = f.indexOf('motivoIndisponivelCarga(bag)'), j = f.indexOf('runTransaction');
    assert.ok(i > 0 && i < j, 'checagem antes de gravar o item');
  }
  const conf = pagina.slice(pagina.indexOf('async function confirmarExpedicao()'), pagina.indexOf('// ── AJUSTE DE OC ──'));
  assert.match(conf, /await db\.runTransaction\(/);
  assert.match(conf, /dadosExpedicaoBag\(/);
  assert.doesNotMatch(conf, /db\.collection\('bags'\)\.doc\(bagDoc\.id\)\.update/);   // não grava mais bag a bag fora da transação
});
