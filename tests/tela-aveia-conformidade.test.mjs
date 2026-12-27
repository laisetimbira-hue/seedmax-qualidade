// Aveia branca: parecer de conformidade com a IN MAPA 45/2013, Anexo VI (sem navegador).
// Rodar: node --test tests/tela-aveia-conformidade.test.mjs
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
function carregar() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nthis.f = { invConformidadeSementes, invConformidadeHtml, AVEIA_BRANCA_IN45, AVEIA_APTIDAO_RNC, aveiaObservacao, invAnalisesOutras };', ctx);
  return ctx.f;
}
const f = carregar();
// cultivar fictícia de aptidão de GRÃO, só para exercitar os limites do Anexo VI da IN 45
f.AVEIA_APTIDAO_RNC.cultivares['CV GRAO TESTE'] = { aptidao: 'graos', especie: 'Avena sativa L.', registro: 0 };
const lote = (categoria, analises, extra = {}) => ({ cultura: 'Aveia Branca', cultivar: 'CV Grão Teste', categoria, germinacao: 92, status: 'Aprovado', analises, ...extra });
const BOM = { 'PUREZA': 98.6, 'OUTRAS ESPÉCIES': 0, 'OUTRAS CULTIVARES': 0, 'MASSA (g)': 1000 };   // cabeçalhos reais da planilha
const item = (r, det) => r.itens.find(i => i.det === det);

test('limites do Anexo VI por categoria (Básica, C1, C2, S1/S2)', () => {
  const c = f.AVEIA_BRANCA_IN45.categorias;
  assert.deepEqual(Object.keys(c), ['BÁSICA', 'C1', 'C2', 'S1', 'S2']);
  for (const k of Object.keys(c)) assert.equal(c[k].pureza, 98.0);
  assert.deepEqual(['BÁSICA', 'C1', 'C2', 'S1'].map(k => [c[k].aveiaPreta, c[k].outrasEspCult, c[k].silvestre, c[k].nocTolerada, c[k].nocProibida, c[k].germ]),
    [[0, 0, 0, 0, 0, 70], [1, 1, 1, 1, 0, 80], [2, 2, 3, 2, 0, 80], [5, 2, 5, 3, 0, 80]]);
  assert.deepEqual(JSON.parse(JSON.stringify(c.S1)), JSON.parse(JSON.stringify(c.S2)));
  assert.deepEqual(JSON.parse(JSON.stringify(f.AVEIA_BRANCA_IN45.massaRefG)), { pureza: 120, cultSilv: 1000, nocivas: 1000 });   // massas de referência rastreáveis
  assert.match(f.AVEIA_BRANCA_IN45.fonteConferida, /IN MAPA 45\/2013/);
});

test('tudo informado e dentro do padrão → Conforme', () => {
  for (const cat of ['Básica', 'BASICA', 'C1', 'c2', 'S1', 'S2']) {
    const r = f.invConformidadeSementes(lote(cat, BOM));
    assert.equal(r.resultado, 'Conforme', cat);
  }
});

test('pureza abaixo do mínimo → Não conforme, mesmo com germinação satisfatória', () => {
  const r = f.invConformidadeSementes(lote('C1', { ...BOM, 'PUREZA': 97.9 }, { germinacao: 99 }));
  assert.equal(r.resultado, 'Não conforme');
  assert.equal(item(r, 'Pureza').sit, 'falha');
  assert.equal(item(r, 'Germinação').sit, 'ok');
  // e continua Não conforme mesmo faltando outras informações
  const r2 = f.invConformidadeSementes(lote('C1', { 'PUREZA': 95 }, { germinacao: 99 }));
  assert.equal(r2.resultado, 'Não conforme');
});

test('pureza em % formatado na planilha (0,985 = 98,5%) e fração ambígua sem marca', () => {
  const ok = f.invConformidadeSementes(lote('C2', { ...BOM, 'PUREZA': 0.985 }, { analises_pct: ['PUREZA'] }));
  assert.equal(item(ok, 'Pureza').sit, 'ok');
  assert.equal(ok.resultado, 'Conforme');
  const amb = f.invConformidadeSementes(lote('C2', { ...BOM, 'PUREZA': 0.985 }));
  assert.equal(item(amb, 'Pureza').sit, 'revisao');
  assert.equal(amb.resultado, 'Revisão técnica');
  const txt = f.invConformidadeSementes(lote('C2', { ...BOM, 'PUREZA': '98,2%' }));
  assert.equal(item(txt, 'Pureza').sit, 'ok');
});

test('contagens não são convertidas em percentual nem aceitas como percentual', () => {
  const r = f.invConformidadeSementes(lote('S2', { ...BOM, 'OUTRAS ESPÉCIES': '0,1%' }));
  assert.equal(item(r, 'Outras espécies (DOSN)').sit, 'revisao');
  const r2 = f.invConformidadeSementes(lote('S2', { ...BOM, 'OUTRAS ESPÉCIES': 0.5 }));
  assert.equal(item(r2, 'Outras espécies (DOSN)').sit, 'revisao');   // contagem precisa ser inteira
  const r3 = f.invConformidadeSementes(lote('S2', { ...BOM, 'OUTRAS ESPÉCIES': 2 }));
  assert.match(item(r3, 'Outras espécies (DOSN)').txt, /^2 sementes/);
});

test('outras espécies > 0 sem composição → Revisão técnica; acima da soma de todos os máximos → Não conforme', () => {
  const c1 = f.invConformidadeSementes(lote('C1', { ...BOM, 'OUTRAS ESPÉCIES': 1 }));
  assert.equal(c1.resultado, 'Revisão técnica');                       // pode ser nociva proibida (máx. 0)
  const c1alto = f.invConformidadeSementes(lote('C1', { ...BOM, 'OUTRAS ESPÉCIES': 5 }));  // C1: 1+1+1+1+0 = 4
  assert.equal(c1alto.resultado, 'Não conforme');
  const bas = f.invConformidadeSementes(lote('Básica', { ...BOM, 'OUTRAS ESPÉCIES': 1 }));  // Básica: tudo 0
  assert.equal(bas.resultado, 'Não conforme');
});

test('silvestre, nociva tolerada, nociva proibida e aveia preta são avaliadas separadamente quando lançadas', () => {
  const base = { ...BOM, 'OUTRAS ESPÉCIES': 0 };
  assert.equal(f.invConformidadeSementes(lote('C2', { ...base, 'SEMENTES SILVESTRES': 3 })).resultado, 'Conforme');
  assert.equal(f.invConformidadeSementes(lote('C2', { ...base, 'SEMENTES SILVESTRES': 4 })).resultado, 'Não conforme');
  assert.equal(f.invConformidadeSementes(lote('S1', { ...base, 'NOCIVA PROIBIDA': 1 })).resultado, 'Não conforme');
  assert.equal(f.invConformidadeSementes(lote('S1', { ...base, 'NOCIVA TOLERADA': 3 })).resultado, 'Conforme');
  assert.equal(f.invConformidadeSementes(lote('C1', { ...base, 'AVEIA PRETA': 2 })).resultado, 'Não conforme');
  const r = f.invConformidadeSementes(lote('S2', { ...base, 'SEMENTES SILVESTRES': 1, 'NOCIVA TOLERADA': 1 }));
  assert.ok(item(r, 'Semente silvestre') && item(r, 'Semente nociva tolerada'));
  assert.ok(!r.itens.some(i => i.det === 'Outras cultivares' && /silvestre|nociva/i.test(i.txt)));
});

test('OUTRAS ESPÉCIES é o total: com todas as classes lançadas, o restante é outra espécie cultivada', () => {
  const cls = { 'AVEIA PRETA': 1, 'SEMENTES SILVESTRES': 1, 'NOCIVA TOLERADA': 0, 'NOCIVA PROIBIDA': 0 };
  // C1: total 3 = 2 nas classes + 1 cultivada (máx. 1) → Conforme
  const ok = f.invConformidadeSementes(lote('C1', { ...BOM, ...cls, 'OUTRAS ESPÉCIES': 3 }));
  assert.equal(ok.resultado, 'Conforme');
  assert.equal(item(ok, 'Outra espécie cultivada').sit, 'ok');
  assert.match(item(ok, 'Outras espécies (DOSN)').txt, /total 3 = 2 nas classes lançadas \+ 1 de outra espécie cultivada/);
  // C1: total 4 = 2 + 2 cultivadas (máx. 1) → Não conforme
  assert.equal(f.invConformidadeSementes(lote('C1', { ...BOM, ...cls, 'OUTRAS ESPÉCIES': 4 })).resultado, 'Não conforme');
  // total menor que a soma das classes → lançamento incoerente → Revisão técnica
  const inc = f.invConformidadeSementes(lote('C1', { ...BOM, ...cls, 'OUTRAS ESPÉCIES': 1 }));
  assert.equal(inc.resultado, 'Revisão técnica');
  assert.match(item(inc, 'Outras espécies (DOSN)').txt, /conferir os lançamentos/);
  // falta uma classe → composição desconhecida → Revisão técnica
  const { 'NOCIVA PROIBIDA': _, ...semProib } = cls;
  assert.equal(f.invConformidadeSementes(lote('C1', { ...BOM, ...semProib, 'OUTRAS ESPÉCIES': 3 })).resultado, 'Revisão técnica');
});

test('outras cultivares: sem limite de semente no Anexo VI → 0 não pesa; > 0 pede Revisão técnica', () => {
  const zero = f.invConformidadeSementes(lote('C2', BOM));
  assert.equal(item(zero, 'Outras cultivares').sit, 'info');
  const tres = f.invConformidadeSementes(lote('C2', { ...BOM, 'OUTRAS CULTIVARES': 3 }));
  assert.equal(tres.resultado, 'Revisão técnica');
  assert.match(item(tres, 'Outras cultivares').txt, /3 sementes/);
  // não entra no cálculo de outras espécies
  assert.equal(item(tres, 'Outras espécies (DOSN)').sit, 'ok');
});

test('MASSA (g) vazia → massa da RAS (Quadro 1.2) automaticamente; lançada igual conclui; diferente → análise excepcional', () => {
  const { ['MASSA (g)']: _, ...semMassa } = BOM;
  const r = f.invConformidadeSementes(lote('C1', semMassa));
  // aveia de grão (IN 45): a RAS manda 1.000 g na DOSN, a mesma amostra dos máximos da norma → conclui
  assert.equal(r.resultado, 'Conforme');
  assert.equal(item(r, 'Massa da amostra (referência)').sit, 'ok');
  assert.equal(item(r, 'Massa da amostra (referência)').txt, 'massa analisada = RAS (MAPA, 2009), Quadro 1.2, Avena sativa L.: pureza 120 g; DOSN 1.000 g; igual à referência da norma (DOSN 1.000 g)');
  assert.equal(f.invConformidadeSementes(lote('C1', BOM)).resultado, 'Conforme');                                   // 1.000 g confirmada
  assert.equal(f.invConformidadeSementes(lote('C1', { ...BOM, 'MASSA (g)': 500 })).resultado, 'Revisão técnica');   // excepcional, sem excesso
  assert.equal(f.invConformidadeSementes(lote('C1', { ...BOM, 'MASSA (g)': 1030 })).resultado, 'Revisão técnica');  // excepcional
  assert.equal(f.invConformidadeSementes(lote('C1', { ...semMassa, 'NOCIVA PROIBIDA': 1 })).resultado, 'Não conforme');   // massa da RAS: reprova na hora
  assert.equal(f.invConformidadeSementes(lote('C1', { ...BOM, 'NOCIVA PROIBIDA': 1 })).resultado, 'Não conforme');
  // amostra menor que a referência que já passa do máximo → reprova; maior que a referência e acima → sem conclusão
  assert.equal(f.invConformidadeSementes(lote('C1', { ...BOM, 'MASSA (g)': 500, 'NOCIVA PROIBIDA': 1 })).resultado, 'Não conforme');
  const maior = f.invConformidadeSementes(lote('C1', { ...BOM, 'MASSA (g)': 1500, 'NOCIVA TOLERADA': 2 }));
  assert.equal(maior.resultado, 'Revisão técnica');
  assert.match(item(maior, 'Semente nociva tolerada').txt, /sem conclusão/);
  // PMS / PH não são confundidos com massa da amostra
  assert.equal(f.invConformidadeSementes(lote('C1', { ...BOM, 'PMS': 1200, 'PESO HECTOLITRICO': 1100 })).resultado, 'Conforme');
  assert.equal(f.invConformidadeSementes(lote('C1', { ...semMassa, 'PMS': 600, 'PESO HECTOLITRICO': 1000 })).resultado, 'Conforme');   // PMS/PH não viram massa
});

test('categoria desconhecida → Revisão técnica; pureza, germinação ou outras espécies ainda não lançadas → Aguardando análises', () => {
  assert.equal(f.invConformidadeSementes(lote('Comum', BOM)).resultado, 'Revisão técnica');
  assert.equal(f.invConformidadeSementes(lote(null, BOM)).resultado, 'Revisão técnica');
  const { PUREZA: _, ...semPureza } = BOM;
  assert.equal(f.invConformidadeSementes(lote('C1', semPureza)).resultado, 'Aguardando análises');
  assert.equal(f.invConformidadeSementes(lote('C1', BOM, { germinacao: null, status: null })).resultado, 'Aguardando análises');
  const { 'OUTRAS ESPÉCIES': __, ...semOutras } = BOM;
  const r = f.invConformidadeSementes(lote('C1', semOutras));
  assert.equal(r.resultado, 'Aguardando análises');
  assert.match(item(r, 'Outras espécies (DOSN)').txt, /lançar 0/);
  // nada lançado ainda (como os lotes novos da planilha)
  assert.equal(f.invConformidadeSementes(lote('S1', {}, { germinacao: null, status: null })).resultado, 'Aguardando análises');
});

test('prioridade: Não conforme > Revisão técnica > Aguardando análises > Conforme', () => {
  const pend = { germinacao: null, status: null };
  const { 'MASSA (g)': _, 'OUTRAS ESPÉCIES': __, ...parcial } = BOM;          // como 27AB01: pureza e outras cultivares lançadas
  assert.equal(f.invConformidadeSementes(lote('S2', { ...parcial, 'OUTRAS CULTIVARES': 0 }, pend)).resultado, 'Aguardando análises');
  assert.equal(f.invConformidadeSementes(lote('S2', { ...parcial, 'OUTRAS CULTIVARES': 1 }, pend)).resultado, 'Revisão técnica');
  assert.equal(f.invConformidadeSementes(lote('S2', { ...parcial, 'PUREZA': 97.5, 'OUTRAS CULTIVARES': 1 }, pend)).resultado, 'Não conforme');
  assert.equal(f.invConformidadeSementes(lote('S2', { ...BOM, 'MASSA (g)': 800 })).resultado, 'Revisão técnica');   // massa lançada e insuficiente
  assert.equal(f.invConformidadeSementes(lote('S2', { ...BOM, 'PUREZA': 0.99 })).resultado, 'Revisão técnica');   // pureza ambígua
});

test('selo "Aguardando análises" com estilo próprio e itens pendentes marcados', () => {
  const h = f.invConformidadeHtml(lote('S1', {}, { germinacao: null, status: null }));
  assert.match(h, /class="inv-conf-selo agu">IN 45: Aguardando análises/);
  assert.match(h, /<li class="pendente"><b>… Germinação:<\/b>/);
  assert.match(html, /\.inv-conf-selo\.agu \{/);
  assert.match(html, /\.inv-conf li\.pendente b \{/);
});

test('MASSA (g) igual à referência é aceita e aparece no parecer', () => {
  const r = f.invConformidadeSementes(lote('C2', BOM));
  assert.equal(item(r, 'Massa da amostra (referência)').sit, 'ok');
  assert.match(item(r, 'Massa da amostra (referência)').txt, /^1\.000 g lançada = referência \(DOSN 1\.000 g\)/);
  const r2 = f.invConformidadeSementes(lote('C2', { ...BOM, 'MASSA (g)': 999 }));
  assert.equal(r2.resultado, 'Revisão técnica');
  assert.match(item(r2, 'Massa da amostra (referência)').txt, /análise excepcional: 999 g/);
});

test('parecer só lê: Não conforme pela IN 45 não altera o campo status gravado; o selo do parecer não mostra Aprovado/Reprovado', () => {
  const l = lote('C1', { ...BOM, 'PUREZA': 97.0 }, { germinacao: 95, status: 'Aprovado' });
  assert.equal(f.invConformidadeSementes(l).resultado, 'Não conforme');
  assert.equal(l.status, 'Aprovado');
  const h = f.invConformidadeHtml(l);
  assert.ok(!/Aprovado|Reprovado/.test(h));
  assert.match(h, /O status de qualidade considera este parecer/);
});

test('germinação abaixo do padrão da categoria → Não conforme; campo status gravado não muda', () => {
  const l = lote('C1', BOM, { germinacao: 79, status: 'Reprovado' });
  assert.equal(f.invConformidadeSementes(l).resultado, 'Não conforme');
  const bas = lote('Básica', BOM, { germinacao: 75, status: 'Reprovado' });
  assert.equal(f.invConformidadeSementes(bas).resultado, 'Conforme');   // Básica: mínimo 70%
  assert.equal(bas.status, 'Reprovado');
});

test('só leitura: não altera o lote nem os resultados', () => {
  const l = lote('C2', { ...BOM, 'PUREZA': 0.985, 'OUTRAS ESPÉCIES': 2 }, { analises_pct: ['PUREZA'] });
  const antes = JSON.stringify(l);
  f.invConformidadeSementes(l); f.invConformidadeHtml(l);
  assert.equal(JSON.stringify(l), antes);
});

test('cultura sem padrão cadastrado não recebe parecer; trigo usa o próprio padrão da IN 45 (não o da aveia)', () => {
  assert.equal(f.invConformidadeSementes({ cultura: 'Cultura Sem Padrão', categoria: 'C1', analises: BOM }), null);
  assert.match(f.invConformidadeHtml({ cultura: 'Trigo', categoria: 'C1', analises: BOM }), /IN MAPA 45\/2013, Anexo XXVII \(trigo\)/);
});

test('HTML do parecer: selo, motivos e texto escapado', () => {
  const h = f.invConformidadeHtml(lote('C1', { ...BOM, 'PUREZA': '<b>x' }));
  assert.match(h, /IN 45: Revisão técnica/);
  assert.ok(!h.includes('<b>x') && h.includes('&lt;b&gt;x'));
  assert.match(f.invConformidadeHtml(lote('C1', BOM)), /class="inv-conf-selo ok">IN 45: Conforme/);
  // status de qualidade e parecer normativo em colunas separadas, nas duas tabelas (Lotes Detalhados e PGW)
  // status e parecer em colunas separadas na tabela PGW; em Lotes Detalhados o parecer completo fica em "Ver detalhes"
  assert.equal((html.match(/<td class="inv-parecer-cel">/g) || []).length, 0);   // parecer completo só em "Ver detalhes"
  assert.equal((html.match(/<td class="inv-status-curto">\$\{invStatusCelulaCurta\(l\)\}<\/td>/g) || []).length, 2);   // Lotes Detalhados e PGW (Reanálises usa o lote anterior casado: ant)
  assert.match(html, /<tr class="inv-det-row" hidden><td colspan="12">\$\{invDetalheLote\(l\)\}<\/td><\/tr>/);
  assert.equal((html.match(/>Status de qualidade<\/th>/g) || []).length, 2);   // os 2 PDFs
  assert.equal((html.match(/class="inv-st-th"[^>]*>Status<\/th>/g) || []).length, 3);   // coluna STATUS: Lotes Detalhados, PGW e Beneficiamento PGW
  assert.ok(!/status interno/i.test(html), 'o campo "Status interno" saiu de todas as telas');
  assert.equal((html.match(/>Parecer normativo<\/th>/g) || []).length, 0);   // parecer só em "Ver detalhes"
});

test('bloco do dashboard continua com sintaxe válida', () => {
  const blocos = [...html.matchAll(/<script type="text\/seedmax-app">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const bloco = blocos.find(b => b.includes('function invConformidadeSementes('));
  assert.ok(bloco);
  assert.doesNotThrow(() => new vm.Script(bloco));
});
