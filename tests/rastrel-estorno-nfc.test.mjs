// RASTREL: estorno de saída NFC (expedição e indústria) — regras puras, sem navegador nem banco.
// Rodar: node --test tests/rastrel-estorno-nfc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const a = pagina.indexOf('/* RASTREL_ESTORNO_NFC_V1'), b = pagina.indexOf('/* /RASTREL_ESTORNO_NFC_V1 */');
assert.ok(a > 0 && b > a);
const ctx = {};
vm.createContext(ctx);
vm.runInContext(pagina.slice(a, b) + '\nthis.F={saidasEmAberto,analisarEstorno,motivoBloqueioEstorno,dadosEstorno,dadosCargaEstorno,bagsDaCarga,pedidoDaSaida};', ctx);
const F = ctx.F;
const plain = o => JSON.parse(JSON.stringify(o));

const t = s => ({ seconds: s, nanoseconds: 0 });
const saida = (id, s, pedido, extra = {}) => ({ id, tipo_evento: 'saida_expedicao', criado_em: t(s), observacao: 'Expedido — pedido ' + pedido, ...extra });
const bag = (x = {}) => ({ id: 'b1', lote: '26S1A', numero_bag: '26S1A-01', epc: 'E1', status: 'expedido', localizacao_atual: 'A1B1', ...x });

test('número da carga: campo novo ou texto antigo "Expedido — pedido N"', () => {
  assert.equal(F.pedidoDaSaida({ observacao: 'Expedido — pedido 7475' }), '7475');
  assert.equal(F.pedidoDaSaida({ numero_pedido: 'OC 12', observacao: 'Expedido — pedido 7475' }), 'OC 12');
  assert.equal(F.pedidoDaSaida({ observacao: 'outra coisa' }), '');
});

test('saídas em aberto: ignora as já estornadas e as anteriores ao último estorno', () => {
  const movs = [saida('s1', 10, '1'), saida('s2', 11, '1'),
    { id: 'e1', tipo_evento: 'estorno_expedicao', criado_em: t(20), estorno_de: ['s1', 's2'] },
    saida('s3', 30, '2'), { id: 'x', tipo_evento: 'conferencia_carga', criado_em: t(29) }];
  assert.deepEqual(F.saidasEmAberto(movs, 'expedicao').map(m => m.id), ['s3']);
  assert.deepEqual(F.saidasEmAberto(movs.slice(0, 3), 'expedicao'), []);
  // indústria não se mistura com expedição
  assert.deepEqual(F.saidasEmAberto([...movs, { id: 'i1', tipo_evento: 'saida_industria', criado_em: t(40) }], 'industria').map(m => m.id), ['i1']);
});

test('expedição: saída em dobro (clique duplo) entra inteira no mesmo estorno', () => {
  const r = F.analisarEstorno('expedicao', bag(), [saida('s1', 10, '7475'), saida('s2', 11, '7475')], '7475');
  assert.deepEqual(plain(r), { ok: true, saidas: ['s1', 's2'] });
});

test('expedição: bloqueia bag de outra carga, em estoque, sem tag ou sem saída', () => {
  const movs = [saida('s1', 10, '7475')];
  assert.match(F.analisarEstorno('expedicao', bag(), [...movs, saida('s9', 50, '7480', { numero_pedido: '7480' })], '7475').motivo, /outra carga \(7480\)/);
  assert.equal(F.analisarEstorno('expedicao', bag({ status: 'em_estoque' }), movs, '7475').motivo, 'já está em estoque');
  assert.equal(F.analisarEstorno('expedicao', bag({ status: 'industria' }), movs, '7475').motivo, 'status atual: industria');
  assert.equal(F.analisarEstorno('expedicao', bag({ epc: null }), movs, '7475').motivo, 'bag sem tag');
  assert.match(F.analisarEstorno('expedicao', bag(), [], '7475').motivo, /sem registro de expedição/);
  assert.equal(F.analisarEstorno('expedicao', null, movs, '7475').motivo, 'bag não encontrado');
});

test('indústria: estorna a saída em aberto; bag precisa estar com status industria', () => {
  const movs = [{ id: 'i1', tipo_evento: 'saida_industria', criado_em: t(10) }];
  assert.deepEqual(plain(F.analisarEstorno('industria', bag({ status: 'industria' }), movs)), { ok: true, saidas: ['i1'] });
  assert.match(F.analisarEstorno('industria', bag({ status: 'expedido' }), movs).motivo, /status atual: expedido/);
});

test('na transação: bag com status, tag ou atualização diferente bloqueia', () => {
  const esperado = bag({ atualizado_em: t(100) });
  assert.equal(F.motivoBloqueioEstorno('expedicao', bag({ atualizado_em: t(100) }), esperado), '');
  assert.match(F.motivoBloqueioEstorno('expedicao', bag({ atualizado_em: t(100), status: 'em_estoque' }), esperado), /status atual/);
  assert.match(F.motivoBloqueioEstorno('expedicao', bag({ atualizado_em: t(100), epc: 'E2' }), esperado), /tag do bag mudou/);
  assert.match(F.motivoBloqueioEstorno('expedicao', bag({ atualizado_em: t(101) }), esperado), /alterado depois/);
  assert.equal(F.motivoBloqueioEstorno('expedicao', null, esperado), 'bag não encontrado');
});

const usuario = { nome: 'Ana Admin', email: 'ana@x', uid: 'adm' };
test('dados do estorno: bag volta ao estoque na mesma posição, com autoria e ligação às saídas', () => {
  const d = F.dadosEstorno('expedicao', bag(), { motivo: 'carga voltou', posicao: 'Z9', usuario, saidas: ['s1', 's2'], pedido: { id: 'oc1', numero: '7475' } }, 'TS');
  assert.equal(d.bag.status, 'em_estoque');
  assert.equal('localizacao_atual' in d.bag, false);          // posição gravada não muda
  assert.equal('epc' in d.bag, false);                         // tag não é tocada
  assert.equal(d.bag.ultimo_estorno.local, 'A1B1');
  assert.equal(d.mov.tipo_evento, 'estorno_expedicao');
  assert.deepEqual(plain(d.mov.estorno_de), ['s1', 's2']);
  assert.equal(d.mov.status_anterior, 'expedido');
  assert.equal(d.mov.numero_pedido, '7475');
  assert.equal(d.mov.operador, 'Ana Admin');
  assert.equal(d.mov.criado_em, 'TS');
  assert.match(d.mov.observacao, /^Estorno de expedição — pedido 7475 · carga voltou$/);
});

test('dados do estorno: bag sem posição recebe a informada (normalizada); indústria guarda o destino', () => {
  const d = F.dadosEstorno('industria', bag({ status: 'industria', localizacao_atual: '', saida_industria: { destino: 'Ind. Sul' } }),
    { motivo: 'engano', posicao: ' a2 b3 ', usuario, saidas: ['i1'] }, 'TS');
  assert.equal(d.bag.localizacao_atual, 'A2B3');
  assert.equal(d.mov.tipo_evento, 'estorno_industria');
  assert.equal(d.mov.destino_industria, 'Ind. Sul');
  assert.equal('numero_pedido' in d.mov, false);
});

test('carga: estorno parcial mantém o status; todos os bags estornados = "estornado"', () => {
  const itens = [{ bag_id: 'b1' }, { bag_id: 'b2' }, { bag_id: 'b2' }, { bag_id: 'b9', status_validacao: 'divergencia' }];
  assert.deepEqual(plain(F.bagsDaCarga(itens)), ['b1', 'b2']);
  const info = { motivo: 'm', usuario };
  const p = F.dadosCargaEstorno({ status: 'expedido' }, 2, [bag()], info, 'AGORA', 'TS');
  assert.equal(p.status, undefined);
  assert.equal(p.bags_estornados, 1);
  assert.equal(p.estornos.length, 1);
  const tudo = F.dadosCargaEstorno({ status: 'expedido', estornos: p.estornos }, 2, [bag({ id: 'b2' })], info, 'AGORA', 'TS');
  assert.equal(tudo.status, 'estornado');
  assert.equal(tudo.status_antes_estorno, 'expedido');
  assert.equal(tudo.estornos.length, 2);
  assert.equal(tudo.bags_estornados, 2);
  // carga cancelada com bags ainda expedidos: estorna, mas a carga continua cancelada
  const canc = F.dadosCargaEstorno({ status: 'cancelado' }, 1, [bag()], info, 'AGORA', 'TS');
  assert.equal(canc.status, undefined);
  assert.equal(canc.bags_estornados, 1);
});

test('tela: botões de estorno só para ADMIN; nova expedição grava a carga na movimentação', () => {
  assert.match(pagina, /window\.rastrelPerfil === 'ADMIN' && \['expedido','divergencia','cancelado'\]\.includes\(oc\.status\)/);
  assert.match(pagina, /btnEst\.style\.display = window\.rastrelPerfil === 'ADMIN'/);
  assert.match(pagina, /tipo_evento:'saida_expedicao',\s*pedido_id:\s*pedidoAtivo\.id,\s*numero_pedido: pedidoAtivo\.numero,/);
  assert.match(pagina, /if\(estornadas\.has\(doc\.id\)\) return;/);   // comparativo não conta saída estornada
});
