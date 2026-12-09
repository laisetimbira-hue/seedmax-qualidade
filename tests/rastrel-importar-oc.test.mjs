// RASTREL: leitura do PDF "Ordem de Carregamento" do AgroSoft — regras puras.
// A OC aqui é FICTÍCIA (cliente, CNPJ e placa inventados), com as posições x/y do leiaute real.
// Rodar: node --test tests/rastrel-importar-oc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const pagina = html.slice(0, ini) + html.slice(html.indexOf('"', ini));
const a = pagina.indexOf('/* RASTREL_IMPORTAR_OC_V1'), b = pagina.indexOf('/* /RASTREL_IMPORTAR_OC_V1 */');
assert.ok(a > 0 && b > a);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(pagina.slice(a, b) + '\nthis.F={linhasComCelulasOC,interpretarOrdemCarregamentoPdf,itensEsperadosDaOC,localizarItemOC,chavesCultivarOC,mesmaCultivarOC,embalagemOC,normTsiOC,ocsComMesmoNumero,dadosNovaOC};', ctx);
const F = ctx.F;
const plain = o => JSON.parse(JSON.stringify(o));

// célula: [texto, x inicial, x final, y]
const C = (t, x0, x1, y) => ({ t, x: x0, w: x1 - x0, y });
function linhaItem(y, pedido, tsi, cultivar, qtde, emb) {
  const l = [C(pedido, 38, 56, y), C('SOJA', 80, 101, y), C(cultivar, 438 - cultivar.length * 2, 467 + cultivar.length * 2, y), C('SEM', 593, 611, y), C(qtde, 638, 658, y), C(emb, 695, 714, y), C('0', 776, 780, y)];
  if (tsi) l.push(C(tsi, 233, 255, y));
  return l;
}
function ocFicticia({ total2 = '7,00' } = {}) {
  const p1 = [
    C('01/12/2026', 30, 80, 560),
    C('PRODUTOR TESTE', 30, 120, 548), C('CPF/CNPJ:', 300, 340, 548), C('000.000.000-00', 345, 420, 548), C('Data:', 500, 520, 548), C('Pág. 1', 700, 730, 548),
    C('08:15:00', 30, 70, 540),
    C('Ordem de Carregamento Nº: 9901', 300, 460, 510),
    C('Cliente:', 30, 60, 495), C('COOPERATIVA FICTICIA DE SEMENTES E GRAOS DO SU', 65, 300, 495), C('CNPJ\\CPF:', 400, 440, 495), C('00.000.000/0001-00', 445, 530, 495), C('Telefone:', 600, 640, 495),
    C('L', 30, 40, 484), C('Endereço:', 45, 85, 484), C('RUA DE TESTE', 90, 160, 484), C('Cidade/UF:', 300, 345, 484), C('SANTA CIDADE DO SUL -', 350, 450, 484), C('Transportadora:', 500, 560, 484), C('VEICULO PROPRIO', 565, 640, 484), C('Placa:', 700, 725, 484),
    C('RS', 350, 360, 474),
    C('Pedido', 33, 60, 425), C('Produto', 75, 106, 425), C('TSI', 237, 249, 425), C('Cultivar', 437, 467, 425), C('Categoria', 534, 571, 426), C('Peneira', 587, 616, 425), C('Qtde', 639, 657, 425), C('Peso Embalagem', 671, 738, 425), C('Total (Kg)', 760, 797, 426),
    ...linhaItem(414, '1001', 'TSI A.', 'C2605E', '2,00', '5,0M'),
    ...linhaItem(403, '1002', '', 'C2605E', '3,00', '5,0M'),
    C('Total:', 598, 618, 392), C('5,00', 640, 656, 392),
    ...linhaItem(372, '1003', 'TSI B+L', '56IX58RSF I2X (TITANIUM)', '7,00', '4MM'),
    C('Total:', 598, 618, 361), C(total2, 640, 656, 361),
    ...linhaItem(341, '1004', 'TSI A', 'C2550E', '40,00', '125K'),
    C('Total:', 598, 618, 330), C('40,00', 640, 656, 330),
    C('Autorização de Carregamento', 30, 160, 300),
    C('Produto', 30, 60, 290), C('Lote', 500, 520, 290),
    C('AgroSoft Assessoria e Desenvolvimento de Sistemas Ltda.', 30, 300, 20), C('01/12/2026 / 08:16:00', 600, 700, 20),
  ];
  const p2 = [C('01/12/2026', 30, 80, 560), C('Observação:', 30, 80, 500), C('Motorista', 30, 80, 480)];
  return F.linhasComCelulasOC([p1, p2]);
}

test('lê cabeçalho, cliente quebrado em duas linhas, cidade quebrada e placa vazia', () => {
  const oc = F.interpretarOrdemCarregamentoPdf(ocFicticia());
  assert.equal(oc.numero, '9901');
  assert.equal(oc.emitida_em, '2026-12-01T08:15:00');
  assert.deepEqual(plain(oc.emitente), { nome: 'PRODUTOR TESTE', cnpj: '000.000.000-00' });
  assert.equal(oc.cliente.nome, 'COOPERATIVA FICTICIA DE SEMENTES E GRAOS DO SU L');
  assert.equal(oc.cliente.cnpj, '00.000.000/0001-00');
  assert.equal(oc.cliente.cidade_uf, 'SANTA CIDADE DO SUL - RS');
  assert.equal(oc.cliente.endereco, 'RUA DE TESTE');
  assert.equal(oc.transportadora, 'VEICULO PROPRIO');
  assert.equal(oc.placa, '');
  assert.deepEqual(plain(oc.avisos), []);
});

test('itens pelas colunas: TSI vazio não desloca a cultivar; sacas e big bags separados', () => {
  const oc = F.interpretarOrdemCarregamentoPdf(ocFicticia());
  assert.deepEqual(plain(oc.itens.map(i => [i.pedido, i.tsi, i.tsi_norm, i.cultivar, i.peneira, i.quantidade, i.embalagem_tipo])), [
    ['1001', 'TSI A.', 'A', 'C2605E', 'SEM', 2, 'BB'],
    ['1002', '', '', 'C2605E', 'SEM', 3, 'BB'],
    ['1003', 'TSI B+L', 'B+L', '56IX58RSF I2X (TITANIUM)', 'SEM', 7, 'BB'],
    ['1004', 'TSI A', 'A', 'C2550E', 'SEM', 40, 'SC'],
  ]);
  // conferência NFC: só big bags, somados por cultivar
  assert.deepEqual(plain(F.itensEsperadosDaOC(oc.itens)), [{ cultivar: 'C2605E', quantidade: 5 }, { cultivar: '56IX58RSF I2X (TITANIUM)', quantidade: 7 }]);
});

test('total do grupo que não confere vira aviso', () => {
  const oc = F.interpretarOrdemCarregamentoPdf(ocFicticia({ total2: '8,00' }));
  assert.deepEqual(plain(oc.avisos), ['Total 8 não confere com a soma dos itens (7)']);
});

test('PDF que não é OC é recusado', () => {
  assert.throws(() => F.interpretarOrdemCarregamentoPdf(F.linhasComCelulasOC([[C('Laudo de análise', 30, 100, 500)]])), /não parece uma "Ordem de Carregamento"/);
});

test('embalagem: 5,0M e 4MM são big bag; 125K é saca', () => {
  assert.equal(F.embalagemOC('5,0M').tipo, 'BB');
  assert.equal(F.embalagemOC('4MM').tipo, 'BB');
  assert.equal(F.embalagemOC('125K').tipo, 'SC');
  assert.equal(F.embalagemOC('xyz').tipo, '?');
  assert.equal(F.normTsiOC('TSI A.'), 'A');
  assert.equal(F.normTsiOC('B + L'), 'B+L');
});

test('cultivar da OC encontra o nome do bag NFC e o apelido do mapa', () => {
  const ch = F.chavesCultivarOC('56IX58RSF I2X (TITANIUM)');
  assert.ok(F.mesmaCultivarOC(ch, '56IX58RSF I2X — Titanium'));
  assert.ok(F.mesmaCultivarOC(ch, 'TITANIUM'));
  assert.ok(F.mesmaCultivarOC(F.chavesCultivarOC('C2605E'), 'C2605 PAGANELLA'));
  assert.ok(!F.mesmaCultivarOC(F.chavesCultivarOC('C2605E'), 'C2550'));
  assert.ok(!F.mesmaCultivarOC(F.chavesCultivarOC('63E66RSF E (RAÇA)'), 'ORION'));
});

test('onde está: NFC com o mesmo TSI e pilhas do mapa', () => {
  const oc = F.interpretarOrdemCarregamentoPdf(ocFicticia());
  const bags = [{ lote: 'L1', cultivar_nome: '56IX58RSF I2X — Titanium', tratamento: 'TSI B+L' }, { lote: 'L2', cultivar_nome: '56IX58RSF I2X — Titanium', tratamento: 'TSI A.' }];
  const pilhas = [{ cultivar: 'TITANIUM', lote: 'L9', qtd: '12BB', tsi: true, _local: 'Armazém 3 · A3B1' }, { cultivar: 'TITANIUM', lote: 'L8', qtd: '20BB', tsi: false }];
  const r = F.localizarItemOC(oc.itens[2], bags, pilhas);
  assert.equal(r.nfc, 1); assert.deepEqual(plain(r.nfc_lotes), ['L1']);
  assert.equal(r.mapa_bb, 12); assert.equal(r.mapa_pilhas[0].local, 'Armazém 3 · A3B1');
});

test('OC já existente ignora pontuação (7488, 7488*, 7488.)', () => {
  const ocs = [{ numero_pedido: '7488*' }, { numero_pedido: '7488.' }, { numero_pedido: '74880' }];
  assert.equal(F.ocsComMesmoNumero('7488', ocs).length, 2);
});

test('dados gravados: OC aguardando, sem baixa de estoque, com origem e impressão do PDF', () => {
  const oc = F.interpretarOrdemCarregamentoPdf(ocFicticia());
  const d = F.dadosNovaOC(oc, { arquivo: 'x.pdf', sha256: 'abc', paginas: 2 }, { nome: 'Maria Op', email: 'm@x', uid: 'op' }, 'TS');
  assert.equal(d.status, 'aguardando');
  assert.equal(d.origem, 'importada_pdf');
  assert.equal(d.numero_pedido, '9901'); assert.equal(d.numero_oc_norm, '9901');
  assert.equal(d.itens_oc.length, 4);
  assert.equal(d.itens_esperados.length, 2);
  assert.equal(d.documento.sha256, 'abc');
  assert.equal(d.criado_em, 'TS');
  assert.ok(!('estornos' in d) && !('bags_estornados' in d));
});
