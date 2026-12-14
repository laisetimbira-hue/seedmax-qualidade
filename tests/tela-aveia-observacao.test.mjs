// Aveia branca: identificação das espécies na OBSERVAÇÃO e aptidão da cultivar no RNC (sem navegador).
// Rodar: node --test tests/tela-aveia-observacao.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function trecho(ini, fim) {
  const a = html.indexOf(ini), b = html.indexOf(fim, a + 1);
  assert.ok(a > 0 && b > a, 'trecho não encontrado: ' + ini);
  return html.slice(a, b);
}
const ctx = {};
vm.createContext(ctx);
vm.runInContext(
  trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
  trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
  '\nthis.f = { invConformidadeSementes, invConformidadeHtml, AVEIA_APTIDAO_RNC, aveiaObservacao, PADROES_SEMENTES };', ctx);
const f = ctx.f;
f.AVEIA_APTIDAO_RNC.cultivares['CV GRAO TESTE'] = { aptidao: 'graos', especie: 'Avena sativa L.', registro: 0 };
const item = (r, det) => r.itens.filter(i => i.det === det);
// lotes como na planilha ANÁLISES DE SEMENTES INVERNO 26-26 (sem germinação ainda)
const lote = (cultivar, categoria, analises, observacao, extra = {}) =>
  ({ cultura: 'AVEIA BRANCA', cultivar, categoria, germinacao: null, status: null, analises: { ...analises }, observacao, ...extra });   // sem MASSA (g): rotina
const grao = (cat, oe, obs, extra) => lote('CV GRAO TESTE', cat, { 'PUREZA': 99.5, 'OUTRAS ESPECIES': oe, 'MASSA (g)': 1000 }, obs, { germinacao: 92, status: 'Aprovado', ...extra });   // massa da DOSN confirmada

test('aptidão conferida no RNC: as três cultivares são forrageiras (lista oficial de 01/12/2026)', () => {
  const c = JSON.parse(JSON.stringify(f.AVEIA_APTIDAO_RNC.cultivares));
  assert.deepEqual([c['PGA0155'].registro, c['IPR ESMERALDA'].registro, c['IMPACTA'].registro], [56985, 29873, 47315]);
  for (const k of ['PGA0155', 'IPR ESMERALDA', 'IMPACTA']) assert.equal(c[k].aptidao, 'forrageira');
});

test('lê nomes e quantidades da OBSERVAÇÃO sem inventar espécie', () => {
  const o = f.aveiaObservacao('30 Brassica rapa + 126 Avena fatua + 6 trigos');
  assert.deepEqual(JSON.parse(JSON.stringify(o.itens.map(i => [i.n, i.texto]))), [[30, 'Brassica rapa'], [126, 'Avena fatua'], [6, 'trigos']]);
  assert.equal(o.soma, 162);
  assert.deepEqual([...o.itens[1].classes], ['nocTolerada']);                // IN 46/2013, Anexo I
  assert.deepEqual([...o.itens[2].classes], ['outrasEspCult']);
  assert.ok(o.itens[0].classes.length > 1);                                  // sem "var. campestris": não decide
  assert.deepEqual([...f.aveiaObservacao('2 Brassica rapa var. campestris').itens[0].classes], ['nocTolerada']);
  const g = f.aveiaObservacao('1 semente nociva + 1 outra semente');
  assert.deepEqual([...g.itens.map(i => i.classes.length)], [2, 5]);
  const x = f.aveiaObservacao('3 Planta desconhecida');
  assert.equal(x.itens[0].nome, null);                                       // não reconhecida: fica como escrita
  assert.deepEqual([...f.aveiaObservacao('111 Brassica rapa + 127 Avena fatua REPASSE').naoLidos], ['REPASSE']);
  assert.equal(f.aveiaObservacao('REPASSE'), null);                          // observação geral, sem contagem
  assert.equal(f.aveiaObservacao(null), null);
});

test('formato real da planilha: itens separados por ; e ponto final (lotes PGA0155 27AB01–27AB10)', () => {
  // textos reais da OBSERVAÇÃO (14/12/2026); classes conferidas na IN MAPA 46/2013, Anexo I (DOU 25/09/2013)
  const casos = [
    ['27AB01', 99.4, 94, 2, '1 Fallopia convolvulus; 1 trigo.', 'Conforme'],
    ['27AB02', 99.3, 93, 5, '1 Avena fatua; 1 Fallopia convolvulus; 2 Brassica rapa; 1 azevém.', 'Revisão técnica'],
    ['27AB03', 99.7, 91, 8, '1 Avena fatua; 3 Fallopia convolvulus; 2 Brassica rapa; 2 azevéns.', 'Revisão técnica'],
    ['27AB04', 99.5, 96, 9, '2 Fallopia convolvulus; 1 Avena fatua; 5 Brassica rapa; 1 Echinochloa crus-galli.', 'Revisão técnica'],
    ['27AB05', 99.1, 89, 10, '9 Brassica rapa; 1 trigo.', 'Revisão técnica'],
    ['27AB06', 99.7, 88, 15, '1 Avena fatua; 9 Brassica rapa; 3 trigos; 1 azevém; 1 canola.', 'Revisão técnica'],
    ['27AB07', 99.6, 96, 8, '4 Brassica rapa; 2 trigos; 2 azevéns.', 'Revisão técnica'],
    ['27AB08', 99.4, 94, 4, '2 Avena fatua; 2 azevéns.', 'Conforme'],
    ['27AB09', 99.9, 94, 23, '1 Avena fatua; 6 Fallopia convolvulus; 1 Brassica rapa; 16 azevéns.', 'Revisão técnica'],
    ['27AB10', 99.9, 92, 80, '34 Brassica rapa; 1 Avena fatua; 2 Fallopia convolvulus; 1 Amaranthus spp.; 1 trigo; 38 azevéns; 3 canolas.', 'Não conforme'],
  ];
  for (const [loteId, pureza, germ, oe, obs, esperado] of casos) {
    const o = f.aveiaObservacao(obs);
    assert.deepEqual([...o.naoLidos], [], loteId + ': nada sem ler');
    assert.equal(o.soma, loteId === '27AB09' ? 24 : oe, loteId + ': soma');   // 27AB09 soma 24 e OUTRAS ESPÉCIES = 23 (divergência real)
    const r = f.invConformidadeSementes(lote('PGA0155', 'S2', { 'PUREZA': pureza, 'OUTRAS ESPECIES': oe }, obs, { germinacao: germ }));
    assert.equal(r.resultado, esperado, loteId);
  }
  // espécies novas com a classe da IN 46/2013 Anexo I; cultivadas como outra espécie cultivada
  const esp = f.aveiaObservacao('1 Fallopia convolvulus; 1 Echinochloa crus-galli; 1 Amaranthus spp.; 2 azevéns; 3 canolas.');
  assert.deepEqual([...esp.itens.map(i => i.classes[0])], ['nocTolerada', 'nocTolerada', 'nocTolerada', 'outrasEspCult', 'outrasEspCult']);
  assert.equal(esp.soma, 8);
  // vírgula seguida de quantidade também separa; formatos antigos continuam
  assert.equal(f.aveiaObservacao('1 trigo, 2 azevéns').soma, 3);
  assert.equal(f.aveiaObservacao('1 Avena fatua (nociva tolerada); 1 trigo (cultivada).').soma, 2);
  // 27AB02–27AB07 seguem em revisão só pela Brassica rapa sem variedade (não se chuta var. campestris)
  const r02 = f.invConformidadeSementes(lote('PGA0155', 'S2', { 'PUREZA': 99.3, 'OUTRAS ESPECIES': 5 },
    '1 Avena fatua; 1 Fallopia convolvulus; 2 Brassica rapa var. campestris; 1 azevém.', { germinacao: 93 }));
  assert.equal(r02.resultado, 'Conforme');
});

test('27AB04: OUTRAS ESPÉCIES 0 e 9 nocivas na OBSERVAÇÃO → Revisão técnica com a divergência (nunca Conforme)', () => {
  const r = f.invConformidadeSementes(lote('PGA0155', 'S2', { 'PUREZA': 99.5, 'OUTRAS ESPECIES': 0 }, '9 semente nociva '));
  assert.equal(r.resultado, 'Revisão técnica');
  assert.match(item(r, 'Identificação (OBSERVAÇÃO)')[0].txt, /soma 9 .* OUTRAS ESPÉCIES = 0/);
  // mesmo com germinação lançada e cultivar de grão, continua em revisão
  const g = f.invConformidadeSementes(grao('S2', 0, '9 semente nociva '));
  assert.equal(g.resultado, 'Revisão técnica');
  assert.ok(!g.itens.some(i => i.sit === 'falha'));
});

test('soma divergente → Revisão técnica mostrando a divergência, sem reprovação automática pela DOSN', () => {
  // como PGWS226002: 162 na OBSERVAÇÃO e 6 em OUTRAS ESPÉCIES; excesso evidente, mas dados contraditórios
  const r = f.invConformidadeSementes(grao('S2', 6, '30 Brassica rapa + 126 Avena fatua + 6 trigos'));
  assert.equal(r.resultado, 'Revisão técnica');
  assert.ok(!r.itens.some(i => i.sit === 'falha'));
  assert.match(item(r, 'Identificação (OBSERVAÇÃO)')[0].txt, /soma 162 \(30 × Brassica rapa .*126 × Avena fatua .*6 × trigo\) e OUTRAS ESPÉCIES = 6/);
  assert.match(item(r, 'Outras espécies (DOSN)')[0].txt, /não avaliadas contra os limites/);
  // como 27AB10 (42 > soma dos máximos): com a OBSERVAÇÃO divergente, também não reprova
  const r10 = f.invConformidadeSementes(grao('S2', 42, '38 semente nociva + 42 outra semente'));
  assert.equal(r10.resultado, 'Revisão técnica');
  // pureza abaixo do mínimo continua Não conforme (dado próprio, não contraditório)
  assert.equal(f.invConformidadeSementes(grao('S2', 6, '30 Brassica rapa + 126 Avena fatua', { analises: { 'PUREZA': 97, 'OUTRAS ESPECIES': 6 } })).resultado, 'Não conforme');
});

test('soma confere (cultivar de grão): classes da OBSERVAÇÃO contra os limites do Anexo VI', () => {
  const ok = f.invConformidadeSementes(grao('S2', 3, '2 Avena fatua + 1 trigo'));
  assert.equal(ok.resultado, 'Conforme');
  assert.match(item(ok, 'Identificação (OBSERVAÇÃO)')[0].txt, /= 3, igual a OUTRAS ESPÉCIES/);
  const tol = f.invConformidadeSementes(grao('S2', 4, '4 Avena fatua'));              // tolerada S2: máx. 3
  assert.equal(tol.resultado, 'Não conforme');
  assert.match(item(tol, 'Classe: nociva tolerada')[0].txt, /4 sementes .* máximo 3/);
  assert.equal(f.invConformidadeSementes(grao('S2', 3, '3 trigos')).resultado, 'Não conforme');   // cultivada S2: máx. 2
  // nociva sem tipo: 4 > 3 (tolerada) e > 0 (proibida) → excede em qualquer classificação
  assert.equal(f.invConformidadeSementes(grao('S2', 4, '4 semente nociva')).resultado, 'Não conforme');
  // 2 nocivas sem tipo: podem ser toleradas (ok) ou proibidas (não) → identificação insuficiente
  const ins = f.invConformidadeSementes(grao('S2', 2, '2 semente nociva'));
  assert.equal(ins.resultado, 'Revisão técnica');
  assert.match(item(ins, 'Outras espécies (DOSN)')[0].txt, /identificação insuficiente/);
  // Brassica rapa sem variedade: 1 cabe em qualquer classe possível → revisão, não reprova
  assert.equal(f.invConformidadeSementes(grao('S2', 1, '1 Brassica rapa')).resultado, 'Revisão técnica');
  // espécie não reconhecida → revisão
  assert.equal(f.invConformidadeSementes(grao('S2', 1, '1 Planta desconhecida')).resultado, 'Revisão técnica');
});

test('OUTRAS CULTIVARES fica fora da soma de outras espécies (sem contagem duplicada)', () => {
  const r = f.invConformidadeSementes(grao('S2', 3, '2 Avena fatua + 1 trigo', {
    analises: { 'PUREZA': 99.5, 'OUTRAS ESPECIES': 3, 'OUTRAS CULTIVARES': 4 } }));
  assert.match(item(r, 'Identificação (OBSERVAÇÃO)')[0].txt, /igual a OUTRAS ESPÉCIES/);
  assert.equal(item(r, 'Outras cultivares')[0].sit, 'revisao');
});

test('aptidão forrageira (PGA0155, IPR ESMERALDA, IMPACTA) → padrão da IN 44/2016 alterada pela IN 31/2025', () => {
  for (const cv of ['PGA0155', 'IPR ESMERALDA', 'Impacta']) {
    const r = f.invConformidadeSementes(lote(cv, 'S2', { 'PUREZA': 99.5, 'OUTRAS ESPECIES': 0, 'OUTRAS CULTIVARES': 0 }, null, { germinacao: 95 }));
    assert.equal(r.aptidao, 'forrageira');
    assert.equal(r.selo, 'IN 44');
    assert.match(item(r, 'Aptidão (RNC)')[0].txt, /^forrageira .*RNC nº \d+.*IN MAPA 31\/2025.*DOU de 30\/10\/2025/);
    assert.equal(item(r, 'Pureza')[0].sit, 'ok');                                 // S2 forrageira: mínimo 96,0%
    assert.match(item(r, 'Germinação')[0].txt, /mínimo 80%/);    // germinação conferida na matriz normativa 13/12/2026
    assert.equal(r.resultado, 'Conforme', cv);   // germinação conferida: sem item em revisão
  }
  // pureza 96,5% passa no padrão forrageiro S2 (96,0%), que é diferente do grão (98,0%)
  const lp = lote('PGA0155', 'S2', { 'PUREZA': 96.5, 'OUTRAS ESPECIES': 0 }, null);
  assert.equal(item(f.invConformidadeSementes(lp), 'Pureza')[0].sit, 'ok');
  assert.equal(item(f.invConformidadeSementes(lote('PGA0155', 'S2', { 'PUREZA': 95.9, 'OUTRAS ESPECIES': 0 }, null)), 'Pureza')[0].sit, 'falha');
  // DOSN zero sem MASSA (g): a amostra da RAS (1.000 g) é maior que a da norma → nenhuma semente confirma a DOSN;
  // falta só a germinação
  assert.match(f.invConformidadeHtml(lp), /class="inv-conf-selo agu">IN 44: Aguardando análises<\/span><span class="inv-conf-motivo agu">falta lançar: germinação<\/span>/);
  assert.equal(item(f.invConformidadeSementes(lp), 'Outras espécies (DOSN)')[0].sit, 'ok');
});

test('cultivar sem aptidão conferida no RNC → Revisão técnica', () => {
  const r = f.invConformidadeSementes(lote('URS CORONA', 'C1', { 'PUREZA': 99, 'OUTRAS ESPECIES': 0 }, null, { germinacao: 95 }));
  assert.equal(r.resultado, 'Revisão técnica');
  assert.match(item(r, 'Aptidão (RNC)')[0].txt, /sem aptidão conferida no RNC/);
});

test('PGW e Produção Própria avaliadas lote a lote, cada uma na sua tabela', () => {
  const pgw = { ...lote('IMPACTA', 'S2', { 'PUREZA': 99.4, 'OUTRAS ESPECIES': 2 }, '1 Brassica rapa + 68 Avena fatua + 1 trigo'), empresa: 'PGW' };
  const r = f.invConformidadeSementes(pgw);
  assert.equal(r.resultado, 'Revisão técnica');
  assert.match(item(r, 'Identificação (OBSERVAÇÃO)')[0].txt, /soma 70 .* OUTRAS ESPÉCIES = 2/);
  // a tabela PGW (LOTS_SERVICO_INVERNO) e Lotes Detalhados (LOTS_INVERNO): status curto na linha, parecer em "Ver detalhes"
  const pgwTab = trecho('function filterInvernoServico()', '// -------- VISÃO GERAL --------');
  assert.match(pgwTab, /<td class="inv-status-curto">\$\{invStatusCelulaCurta\(l\)\}<\/td>/);
  assert.match(pgwTab, /<tr class="inv-det-row" hidden><td colspan="12">\$\{invDetalheLote\(l, /);
  assert.match(pgwTab, /colspan="12"/);
});

test('preserva o texto original da observação, as contagens e o campo status gravado', () => {
  const l = lote('PGA0155', 'S2', { 'PUREZA': 99.4, 'OUTRAS ESPECIES': 1 }, '1 semente nociva + 1 outra semente', { germinacao: 93, status: 'Aprovado' });
  const antes = JSON.stringify(l);
  const r = f.invConformidadeSementes(l);
  f.invConformidadeHtml(l);
  assert.equal(JSON.stringify(l), antes);
  assert.equal(l.status, 'Aprovado');
  assert.equal(item(r, 'Observação original')[0].txt, '1 semente nociva + 1 outra semente');
  assert.ok(!r.itens.some(i => /%/.test(i.txt) && /semente/.test(i.det)));   // contagem não vira percentual
});

test('texto da observação é escapado no HTML', () => {
  const h = f.invConformidadeHtml(lote('PGA0155', 'S2', { 'OUTRAS ESPECIES': 1 }, '1 <img src=x onerror=1>'));
  assert.ok(!h.includes('<img') && h.includes('&lt;img'));
});

test('estrutura por cultura: matriz normativa cadastrada; cultura fora dela sem parecer', () => {
  assert.deepEqual(Object.keys(f.PADROES_SEMENTES), ['AVEIA BRANCA', 'CEVADA', 'TRIGO', 'ERVILHA', 'AVEIA PRETA', 'AZEVEM', 'ERVILHACA', 'NABO', 'TRITICALE', 'CENTEIO', 'CANOLA', 'TRIGO MOURISCO']);
  for (const cultura of ['Aveia Amarela', 'Cultura Sem Padrão'])
    assert.equal(f.invConformidadeSementes({ cultura, cultivar: 'IMPACTA', categoria: 'S2', analises: { 'PUREZA': 90, 'OUTRAS ESPECIES': 50 }, observacao: '50 Avena fatua' }), null, cultura);
  // trigo não herda a aveia: padrão da IN 45, Anexo XXVII, mesmo com cultivar de aveia no campo
  const tr = f.invConformidadeSementes({ cultura: 'TRIGO', cultivar: 'IMPACTA', categoria: 'S2', analises: {} });
  assert.equal(tr.itens[0].det, 'Padrão da cultura');
  assert.match(tr.norma, /Anexo XXVII \(trigo\)/);
});
