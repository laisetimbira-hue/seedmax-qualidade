// RASTREL: leitura do PDF "Ordem de Produção" do AgroSoft — regras puras (etapa 1: nada é gravado).
// A OP aqui é FICTÍCIA (número, lotes, cultivar e campo inventados), com as posições x/y do leiaute real.
// Rodar: node --test tests/rastrel-importar-op.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const bloco = nome => { const a = pagina.indexOf('/* ' + nome), b = pagina.indexOf('/* /' + nome + ' */'); assert.ok(a > 0 && b > a, nome); return pagina.slice(a, b); };
const ctx = {}; vm.createContext(ctx);
vm.runInContext(bloco('RASTREL_IMPORTAR_OC_V1') + '\n' + bloco('RASTREL_IMPORTAR_OP_V1') +
  '\nthis.F={linhasComCelulasOC,interpretarOrdemProducaoPdf,unidadeOP,errosLoteOP,avisosOP,associacaoSafraOP,edicoesOP,duplicidadesOP,idOP,idReservaLoteOP,motivosNaoGravarOP,dadosNovaOP,dadosReservaLoteOP,OP_MAX_LOTES};', ctx);
const F = ctx.F;
const plain = o => JSON.parse(JSON.stringify(o));
const SAFRAS = {
  SOJA2526: { codigo: 'SOJA2526', nome: 'Verão 25/26', culturas: ['Soja'] },
  INV2626: { codigo: 'INV2626', nome: 'Inverno 26/26', culturas: ['Trigo', 'Cevada', 'Aveia Branca', 'Aveia Preta'] },
};

// célula: [texto, x inicial, largura aproximada, y]
const C = (t, x, y) => ({ t, x, w: t.length * 4.5, y });
function opFicticia({ unidade2 = 'BB700', qtd2 = '10', kg = '14000', lote2 = '99ZZ101', benef = null } = {}) {
  const p = [
    C('Pág. 1', 543, 805),
    C('Ordem de Produção', 219, 781),
    C('Solicitação de Beneficiamento', 183, 763),
    C('Dados Gerais', 252, 740),
    C('Ordem de Produção:', 39, 723), C('9902', 132, 723), C('Data Início:', 390, 723), C('01/12/2026', 445, 723),
    C('Cultivar:', 39, 705), C('TESTE01', 83, 705), C('Categoria:', 390, 705), C('S2', 441, 705),
    C('Quantidade Beneficiar (Kg):', 39, 688), C(kg, 154, 688), C('Safra:', 390, 688), C('2026/2027', 416, 688),
    C('Classificação Semente:', 39, 671), C('Campo:', 300, 671), C('PRODUTOR TESTE', 342, 671),
    C('Depósito dos Lotes:', 39, 655), C('DEPOSITO TESTE', 127, 655), C('Tamanho dos Blocos:', 300, 655),
    C('Solicitado para:', 39, 638),
    C('Observações:', 39, 621),
    C('Número do Lote', 33, 593), C('% Umidade', 161, 593), C('Ph', 268, 593), C('Unidade', 291, 593), C('Quantidade Lote', 375, 593), C('Quantidade Beneficiada', 445, 593),
    C('99ZZ100', 33, 578), C('0', 199, 578), C('0', 268, 578), C('BB700', 295, 578), C('10', 427, 578),
    C(lote2, 33, 564), C('0', 199, 564), C('0', 268, 564), C(unidade2, 295, 564), C(qtd2, 427, 564),
    C('Insumos', 30, 550), C('Depósito', 161, 550), C('Unidade', 280, 550), C('Quantidade Beneficiar', 351, 550), C('Quantidade Beneficiada', 444, 550),
    C('AVEIA BRANCA', 30, 536), C('DEPOSITO TESTE', 161, 536), C('BB700', 280, 536), C(kg, 413, 536),
    C('LOCALIZAÇÃO: ARMAZÉM_______________BLOCO__________________', 33, 504),
    C('Responsável', 388, 444),
    C('AgroSoft Assessoria e Desenvolvimento de Sistemas Ltda.', 30, 37), C('01/12/2026 / 11:09:13', 488, 37),
  ];
  if (benef) p.push(C(benef, 490, 578));
  return F.linhasComCelulasOC([p]);
}

test('lê cabeçalho, lotes (previstos) e espécie; safra fica como na OP', () => {
  const op = F.interpretarOrdemProducaoPdf(opFicticia());
  assert.equal(op.numero, '9902');
  assert.equal(op.data_inicio, '2026-12-01');
  assert.equal(op.cultivar, 'TESTE01');
  assert.equal(op.categoria, 'S2');
  assert.equal(op.safra_op, '2026/2027');
  assert.equal(op.kg_beneficiar, 14000);
  assert.equal(op.campo, 'PRODUTOR TESTE');
  assert.equal(op.deposito, 'DEPOSITO TESTE');
  assert.equal(op.classificacao, '');
  assert.equal(op.especie, 'AVEIA BRANCA');
  assert.deepEqual(plain(op.lotes.map(l => [l.lote, l.unidade, l.embalagem_tipo, l.kg_por_embalagem, l.qtd_prevista, l.qtd_beneficiada_pdf])), [
    ['99ZZ100', 'BB700', 'BB', 700, 10, null],
    ['99ZZ101', 'BB700', 'BB', 700, 10, null],
  ]);
  assert.deepEqual(plain(F.avisosOP(op)), []);
  assert.deepEqual(plain(op.lotes.map(F.errosLoteOP)), [[], []]);
});

test('associação ao Inverno é só para conferência (não converte o ano)', () => {
  const op = F.interpretarOrdemProducaoPdf(opFicticia());
  assert.deepEqual(plain(F.associacaoSafraOP(op, SAFRAS)), { safra_op: '2026/2027', codigo: 'INV2626', nome: 'Inverno 26/26', cultura: 'Aveia Branca' });
  assert.equal(op.safra_op, '2026/2027');
  assert.equal(F.associacaoSafraOP({ ...op, especie: 'MILHO' }, SAFRAS).codigo, '');
});

test('só BB<kg> é reconhecido: sacaria/palete não recebem suposição', () => {
  assert.deepEqual(plain(F.unidadeOP('BB700')), { tipo: 'BB', kg: 700, rotulo: 'BB700' });
  for (const u of ['SC40', 'SC25', 'PL1000', 'PALETE', '', 'KG']) assert.equal(F.unidadeOP(u).tipo, '?', u);
  const op = F.interpretarOrdemProducaoPdf(opFicticia({ unidade2: 'SC40' }));
  assert.equal(op.lotes[1].embalagem_tipo, '?');
  assert.match(F.errosLoteOP(op.lotes[1])[0], /não reconhecida/);
  assert.deepEqual(plain(F.avisosOP(op)), []);   // conferência de kg só com todos os lotes em BB
});

test('avisos: kg que não confere e Quantidade Beneficiada já preenchida', () => {
  const op = F.interpretarOrdemProducaoPdf(opFicticia({ kg: '15000', benef: '9' }));
  assert.equal(op.lotes[0].qtd_beneficiada_pdf, 9);
  assert.deepEqual(plain(F.avisosOP(op)), [
    'soma dos lotes (14000 kg) difere da Quantidade Beneficiar (15000 kg)',
    'a OP já traz "Quantidade Beneficiada" — o estoque real só entra na confirmação da produção',
  ]);
});

test('erros do lote: quantidade inválida e lote vazio', () => {
  assert.deepEqual(plain(F.errosLoteOP({ lote: '', qtd_prevista: 0, embalagem_tipo: 'BB' })), ['lote sem número', 'quantidade prevista: número inteiro maior que zero']);
  assert.deepEqual(plain(F.errosLoteOP({ lote: '99ZZ1', qtd_prevista: 2.5, embalagem_tipo: 'BB' })), ['quantidade prevista: número inteiro maior que zero']);
  assert.deepEqual(plain(F.errosLoteOP({ lote: '99Z#1', qtd_prevista: 3, embalagem_tipo: 'BB' })), ['lote com caracteres inválidos']);
});

test('rejeita PDF que não é OP e OP sem tabela de lotes', () => {
  assert.throws(() => F.interpretarOrdemProducaoPdf(F.linhasComCelulasOC([[C('Ordem de Carregamento Nº: 1', 30, 500)]])), /Ordem de Produção/);
  assert.throws(() => F.interpretarOrdemProducaoPdf(F.linhasComCelulasOC([[C('Ordem de Produção:', 39, 723), C('1', 132, 723)]])), /tabela de lotes/);
});

test('edições na prévia ficam registradas (lido × editado)', () => {
  const op = F.interpretarOrdemProducaoPdf(opFicticia());
  op._lido = JSON.parse(JSON.stringify({ cultivar: op.cultivar, categoria: op.categoria, campo: op.campo, lotes: op.lotes }));
  assert.deepEqual(plain(F.edicoesOP(op)), []);
  op.categoria = 'S1'; op.lotes[1].qtd_prevista = 8; op.lotes[0].lote = '99ZZ109';
  assert.deepEqual(plain(F.edicoesOP(op)), [
    { campo: 'categoria', de: 'S2', para: 'S1' },
    { campo: 'lote', linha: 1, de: '99ZZ100', para: '99ZZ109' },
    { campo: 'qtd_prevista', linha: 2, de: 10, para: 8 },
  ]);
});

test('duplicidades: na seleção (OP, PDF e lote) e no RASTREL (bags, sacaria e mapa)', () => {
  const a = { numero: '9902', documento: { arquivo: 'a.pdf', sha256: 'h1' }, lotes: [{ lote: '99ZZ100' }, { lote: '99ZZ101' }] };
  const b = { numero: '9902.', documento: { arquivo: 'b.pdf', sha256: 'h2' }, lotes: [{ lote: '99ZZ200' }] };
  const c = { numero: '9903', documento: { arquivo: 'c.pdf', sha256: 'h1' }, lotes: [{ lote: '99zz101' }, { lote: '99ZZ300' }, { lote: '99ZZ300' }] };
  const ex = {
    bags: [{ lote: '99ZZ200', status: 'aguardando_tag', safra: 'INV2626' }, { lote: '99ZZ200', status: 'em_estoque', safra: 'INV2626' }],
    sacaria: [{ lote: '99ZZ300', tipo: 'pilha', status: 'em_estoque', armazem: 'Armazém 2', bloco: 'B1', fila: 1, saldo_sc: 40 }],
    pilhas: [{ lotes: ['99ZZ100.'], local: 'Armazém 3 · A3B05 · fila 1', qtd: '9BB' }],
  };
  const d = plain(F.duplicidadesOP([a, b, c], ex));
  assert.deepEqual(d[0].op, ['OP 9902 repetida nesta seleção (b.pdf)', 'mesmo PDF escolhido duas vezes']);
  assert.deepEqual(d[0].lotes, [['já está no mapa físico: Armazém 3 · A3B05 · fila 1 (9BB)'], ['lote também na OP 9903 desta seleção']]);
  assert.deepEqual(d[1].lotes, [['já existe no RASTREL: 2 bag(s) (1 aguardando_tag, 1 em_estoque; safra INV2626)']]);
  assert.deepEqual(d[2].op, ['mesmo PDF escolhido duas vezes']);
  assert.deepEqual(d[2].lotes[1], ['lote repetido nesta OP (linha 3)', 'já existe na sacaria: pilha em Armazém 2 · B1 · fila 1 (40 SC, em_estoque)']);
  assert.deepEqual(F.duplicidadesOP([{ numero: '1', documento: {}, lotes: [{ lote: 'X1' }] }], { bags: [], sacaria: [], pilhas: [] })[0].lotes[0].length, 0);
});

test('duplicidade contra OPs já gravadas (OP cancelada também bloqueia: reservas são permanentes)', () => {
  const nova = { numero: '9902', documento: { sha256: 'h1' }, lotes: [{ lote: '99ZZ100' }, { lote: '99ZZ200' }] };
  const ex = { ops: [
    { id: 'op-9902', numero: '9902', status: 'prevista', lotes: ['99ZZ100'], documento: { sha256: 'h9' } },
    { id: 'op-9800', numero: '9800', status: 'prevista', lotes: ['99ZZ200'], documento: { sha256: 'h1' } },
    { id: 'op-9700', numero: '9700', status: 'cancelada', lotes: ['99ZZ100'], documento: {} },
  ] };
  const d = plain(F.duplicidadesOP([nova], ex))[0];
  assert.deepEqual(d.op, ['OP 9902 já importada no RASTREL (prevista)', 'este PDF já foi importado (OP 9800)']);
  assert.deepEqual(d.lotes, [['lote já está na OP 9700 (cancelada)'], ['lote já está na OP 9800 (prevista)']]);
  // OP cancelada com o mesmo número também bloqueia (o documento op-<número> nunca é apagado)
  const outra = plain(F.duplicidadesOP([{ numero: '9700', documento: { sha256: 'hx' }, lotes: [{ lote: '99QQ1' }] }], ex))[0];
  assert.deepEqual(outra.op, ['OP 9700 já importada no RASTREL (cancelada)']);
});

test('OP com mais lotes que o limite das regras é bloqueada na prévia, com motivo claro', () => {
  const lotes = Array.from({ length: 13 }, (_, i) => ({ lote: '99LM' + i, unidade: 'BB700', embalagem_tipo: 'BB', kg_por_embalagem: 700, qtd_prevista: 1 }));
  const vazio = { op: [], lotes: lotes.map(() => []) };
  assert.equal(F.OP_MAX_LOTES, 12);
  assert.deepEqual(plain(F.motivosNaoGravarOP({ numero: '9950', lotes }, vazio, true)),
    ['OP com 13 lotes: o RASTREL grava no máximo 12 lotes por OP (divida a OP no AgroSoft ou fale com o ADMIN)']);
  assert.deepEqual(plain(F.motivosNaoGravarOP({ numero: '9951', lotes: lotes.slice(0, 12) }, { op: [], lotes: lotes.slice(0, 12).map(() => []) }, true)), []);
});

test('OP só é gravada inteira: qualquer pendência bloqueia', () => {
  const op = F.interpretarOrdemProducaoPdf(opFicticia());
  const limpo = { op: [], lotes: [[], []] };
  assert.deepEqual(plain(F.motivosNaoGravarOP(op, limpo, true)), []);
  assert.deepEqual(plain(F.motivosNaoGravarOP(op, limpo, false)), ['duplicidades não verificadas']);
  assert.deepEqual(plain(F.motivosNaoGravarOP(op, { op: [], lotes: [[], ['já existe no RASTREL: 1 bag(s)']] }, true)), ['lote 99ZZ101: já existe no RASTREL: 1 bag(s)']);
  const sc = F.interpretarOrdemProducaoPdf(opFicticia({ unidade2: 'SC40' }));
  assert.equal(F.motivosNaoGravarOP(sc, limpo, true).length, 1);
});

test('documento da OP prevista: safra como na OP, lido × editado, nada de estoque', () => {
  const op = F.interpretarOrdemProducaoPdf(opFicticia());
  op.documento = { arquivo: 'op.pdf', sha256: 'h1', paginas: 1 };
  op._lido = JSON.parse(JSON.stringify({ cultivar: op.cultivar, categoria: op.categoria, campo: op.campo, lotes: op.lotes }));
  op.lotes[1].qtd_prevista = 8;
  const u = { nome: 'Maria', email: 'm@x', uid: 'u1' };
  const d = plain(F.dadosNovaOP(op, F.associacaoSafraOP(op, SAFRAS), u, 'TS'));
  assert.equal(F.idOP('9902.'), 'op-9902');
  assert.equal(d.numero_norm, '9902'); assert.equal(d.status, 'prevista'); assert.equal(d.estoque_criado, false);
  assert.equal(d.safra_op, '2026/2027'); assert.equal(d.associacao_inverno.codigo, 'INV2626'); assert.equal(d.associacao_inverno.so_conferencia, true);
  assert.deepEqual(d.lotes, ['99ZZ100', '99ZZ101']);
  assert.deepEqual(d.itens[1], { item: 2, lote: '99ZZ101', unidade: 'BB700', embalagem_tipo: 'BB', kg_por_embalagem: 700, qtd_prevista: 8, umidade: 0, ph: 0, lido_do_pdf: { lote: '99ZZ101', qtd_prevista: 10 } });
  assert.deepEqual(d.edicoes, [{ campo: 'qtd_prevista', linha: 2, de: 10, para: 8 }]);
  assert.deepEqual(d.avisos, ['soma dos lotes (12600 kg) difere da Quantidade Beneficiar (14000 kg)']);
  assert.deepEqual(d.importado_por, u);
  assert.ok(!JSON.stringify(d).includes('undefined'));
  for(const k of ['qtd_produzida', 'confirmacoes', 'bags_criados', 'sacaria_criada']) assert.ok(!(k in d), k);
  assert.deepEqual(plain(F.dadosReservaLoteOP('99zz101', op, u, 'TS')), { lote: '99ZZ101', op_id: 'op-9902', numero_op: '9902', criado_em: 'TS', criado_por: u });
});

test('id da reserva aceita lote com barra', () => {
  assert.equal(F.idReservaLoteOP(' 27ab400 '), '27AB400');
  assert.equal(F.idReservaLoteOP('12/34'), '12%2F34');
});
