// PDF de Qualidade (Inverno 26-26) e de Prestação de Serviço: Vigor, TZ (%), PMS e PH
// em "Resultados de Qualidade" (sem navegador). Rodar: node --test tests/pdf-inverno-resultados.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// recorta a função de nível superior pelo nome (contando chaves)
function funcao(nome) {
  const ini = html.indexOf('function ' + nome + '(');
  assert.ok(ini >= 0, nome);
  let i = html.indexOf('{', ini), n = 0;
  for (; i < html.length; i++) { if (html[i] === '{') n++; else if (html[i] === '}' && --n === 0) break; }
  return html.slice(ini, i + 1);
}

function carregar() {
  const ctx = {};
  vm.createContext(ctx);
  const nomes = ['invBenefEsc', 'invAnaliseNormalizar', 'invAnaliseCampos', 'invAnaliseSelecionar', 'invAnaliseFormatar',
    'invAnaliseTzTexto', 'invAnaliseTzCelula', 'invAnaliseCelula', 'invStatusTxt', 'ldEsc', 'ldNum', 'ldVal', 'ldKv', 'ldServAnalise',
    'ldStatusLista', 'ldPaginaInverno', 'ldPaginaServico', 'ldResumoInverno', 'ldResumoServico'];
  // status de qualidade (invStatusQualidade) e suas dependências: bloco de resultados laboratoriais
  const ini = html.indexOf('// Resultados laboratoriais do Inverno na mesma linha'), fim = html.indexOf('// -------- LOTES DETALHADOS --------');
  vm.runInContext(nomes.map(funcao).join('\n') + '\n' + html.slice(ini, fim) + `
    function pesoLoteInverno(l) { return { bags: 10, kg: 12000, alerta: null }; }
    function invServicoEmpresa(l) { return l.empresa || 'PGW'; }
    function invBenefDoLotePgw(l) { return []; }
    this.f = { ${nomes.join(', ')} };`, ctx);
  return ctx.f;
}

// linhas da tabela "Resultados de Qualidade": [[análise, resultado sem tags], ...]
function resultados(paginaHtml) {
  const sec = paginaHtml.slice(paginaHtml.indexOf('<h3>Resultados de Qualidade</h3>'));
  const corpo = sec.slice(sec.indexOf('<tbody>'), sec.indexOf('</tbody>'));
  return [...corpo.matchAll(/<tr><td>(.*?)<\/td><td class="n">(.*?)<\/td><\/tr>/g)].map(m => [m[1], m[2].replace(/<[^>]+>/g, '')]);
}

const K = 'TETRAZOLIO VIABILIDADE';
const INV = { lote: '27AB01', cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', data: '01/10/2026', embalagem: 'BB',
  germinacao: 92, status: 'Aprovado',
  analises: { 'OFICIAL GERMINAÇÃO': 92, 'OFICIAL VIGOR': 88, [K]: 0.91, 'OFICIAL PMS': 30.2, 'PH': 52.1, 'UMIDADE': 12.1 },
  analises_pct: [K] };

test('Inverno: Germinação, Vigor, TZ (%), PMS, PH e Status, nessa ordem', () => {
  const f = carregar();
  assert.deepEqual(resultados(f.ldPaginaInverno(INV, 1, 1)), [
    ['Germinação', '92%'], ['Vigor', '88'], ['TZ (%)', '91%'], ['PMS (g)', '30,2'], ['PH', '52,1'],
    ['Status de qualidade', 'Aguardando resultados'], ['Motivo do status', 'falta lançar: pureza, DOSN · OC não analisada']]);   // germinação e vigor bons não bastam
});

test('TZ (%) no PDF é o mesmo texto da tela (PR #37), nos dois formatos da planilha', () => {
  const f = carregar();
  for (const l of [INV, { ...INV, analises: { [K]: 87.5 }, analises_pct: undefined }, { ...INV, analises: { [K]: '89%' } }]) {
    const tela = f.invAnaliseTzCelula(l).replace(/<[^>]+>/g, '');
    const pdf = resultados(f.ldPaginaInverno(l, 1, 1)).find(r => r[0] === 'TZ (%)')[1];
    assert.equal(pdf, tela);
  }
  assert.equal(f.invAnaliseTzTexto({ analises: { [K]: 87.5 } }), '87,5%');
  assert.equal(INV.analises[K], 0.91);                          // valor real intacto
});

test('Inverno sem resultados: — em cada análise; identificação e peso preservados', () => {
  const f = carregar();
  const l = { lote: '27AB53', cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', germinacao: null, status: null, analises: {} };
  const pag = f.ldPaginaInverno(l, 2, 3);
  assert.deepEqual(resultados(pag), [['Germinação', '—'], ['Vigor', '—'], ['TZ (%)', '—'], ['PMS (g)', '—'], ['PH', '—'],
    ['Status de qualidade', 'Aguardando resultados'], ['Motivo do status', 'falta lançar: germinação, pureza, DOSN · em revisão técnica — Padrão aplicável: falta: categoria válida (Básica, C1, C2, S1 ou S2; lançada &quot;—&quot;) · Vigor não analisado · OC não analisada']]);
  for (const t of ['<h3>Identificação</h3>', '<h3>KG / quantidade</h3>', '27AB53', 'IPR ESMERALDA', '12.000 kg', '2 de 3']) assert.ok(pag.includes(t), t);
});

test('Prestação de Serviço: TZ (%) depois de Vigor, sem repetir em outras análises', () => {
  const f = carregar();
  const l = { empresa: 'AMBEV', lote: 'ZVALG56001', cultura: 'Cevada', cultivar: 'ABI VALENTE', germinacao: 95, status: 'Aprovado',
    analises: { 'OFICIAL VIGOR': 90, [K]: 0.935, 'PMS': 45, 'PH': 65.3, 'PUREZA %': 98.5 }, analises_pct: [K] };
  const pag = f.ldPaginaServico(l, 1, 1);
  const r = resultados(pag);
  assert.deepEqual(r.map(x => x[0]), ['Germinação', 'Vigor', 'TZ (%)', 'PMS (g)', 'PH', 'PUREZA %', 'Status de qualidade', 'Motivo do status', 'Observação']);
  assert.equal(r.find(x => x[0] === 'TZ (%)')[1], '93,5%');
  assert.equal((pag.match(/TETRAZ/g) || []).length, 0);
  assert.ok(pag.includes('Lote · AMBEV'));                       // relatório da empresa do lote
  const semTz = resultados(f.ldPaginaServico({ ...l, analises: { PMS: 45 }, analises_pct: undefined }, 1, 1));
  assert.equal(semTz.find(x => x[0] === 'TZ (%)')[1], '—');
});

// tabela de resumo: [cabeçalhos], [[células sem tags] por linha]
function resumo(tabela) {
  const ths = [...tabela.matchAll(/<th(?:\s[^>]*)?>(.*?)<\/th>/g)].map(m => m[1]);
  const linhas = [...tabela.matchAll(/<tr><td>([\s\S]*?)<\/tr>/g)].map(m =>
    [...('<td>' + m[1]).matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => c[1].replace(/<[^>]+>/g, '')));
  return { ths, linhas };
}

test('resumo do PDF de Inverno: Vigor (%) entre Germinação e TZ (%), mesmos textos da tela', () => {
  const f = carregar();
  const sem = { lote: '27AB53', cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', germinacao: null, status: null, analises: {} };
  const soTz = { ...INV, lote: '27AB02', analises: { [K]: 0.9 }, analises_pct: [K] };   // TZ Viabilidade não é Vigor
  const tabela = f.ldResumoInverno([INV, sem, soTz]);
  const { ths, linhas } = resumo(tabela);
  assert.deepEqual(ths, ['Lote', 'Data', 'Cultura', 'Cultivar', 'Categoria', 'Germinação', 'Vigor (%)', 'TZ (%)', 'Status de qualidade', 'Bags', 'kg do lote']);
  const iV = ths.indexOf('Vigor (%)'), iTz = ths.indexOf('TZ (%)');
  assert.ok(linhas.every(l => l.length === ths.length));
  assert.deepEqual(linhas.map(l => l[iV]), ['88', '—', '—']);
  assert.deepEqual(linhas.map(l => l[iTz]), ['91%', '—', '90%']);
  for (const [i, l] of [INV, sem, soTz].entries()) {
    assert.equal(linhas[i][iV], f.invAnaliseCelula(l, 'vigor').replace(/<[^>]+>/g, ''));   // igual à tela do lote
    assert.equal(linhas[i][iTz], f.invAnaliseTzCelula(l).replace(/<[^>]+>/g, ''));
  }
  // demais colunas e valores sem alteração
  assert.deepEqual(linhas[0].filter((_, i) => i !== iV && i !== iTz), ['27AB01', '01/10/2026', 'Aveia Branca', 'PGA0155', 'S2', '92%', 'Aguardando resultadosfalta lançar: pureza, DOSN · OC não analisada', '10', '12.000']);   // status com o motivo logo abaixo
  assert.ok(tabela.startsWith('<table class="ldp-lista ldp-lista-inv">'));
});

test('A4: resumo do Inverno com células mais justas e cabeçalhos que quebram no espaço; demais tabelas iguais', () => {
  const css = html.slice(html.indexOf('#ld-print .ldp-lista {'), html.indexOf('#ld-print .n {'));
  assert.match(css, /#ld-print \.ldp-lista\.ldp-lista-inv th, #ld-print \.ldp-lista\.ldp-lista-inv td \{ padding: 4px 4px; \}/);
  assert.match(css, /#ld-print \.ldp-lista\.ldp-lista-inv th \{ white-space: normal !important;/);
  assert.doesNotMatch(css, /table-layout/);                         // largura automática: nada é cortado
  assert.equal((html.match(/ldp-lista-inv/g) || []).length, 4);       // 3 seletores no CSS + só o resumo do Inverno
  const f = carregar();
  assert.ok(f.ldResumoServico([]).startsWith('<table class="ldp-lista">'));
});

test('resumo do PDF de Prestação de Serviço: TZ (%) logo após Vigor', () => {
  const f = carregar();
  const l = { empresa: 'AMBEV', lote: 'ZVALG56001', cultura: 'Cevada', cultivar: 'ABI VALENTE', germinacao: 95, status: 'Aprovado', bags: 20, kg: 20000,
    analises: { 'OFICIAL VIGOR': 90, [K]: 0.935, 'PMS': 45, 'PH': 65.3 }, analises_pct: [K] };
  const sem = { empresa: 'AMBEV', lote: 'ZVALG56002', cultura: 'Cevada', cultivar: 'ABI VALENTE', germinacao: null, status: null, analises: {} };
  const { ths, linhas } = resumo(f.ldResumoServico([l, sem]));
  assert.deepEqual(ths, ['Lote', 'Empresa', 'Cultura', 'Cultivar', 'Germinação', 'Vigor', 'TZ (%)', 'PMS', 'PH', 'Status de qualidade', 'Bags', 'kg do lote']);
  assert.ok(linhas.every(x => x.length === ths.length));
  assert.deepEqual(linhas[0], ['ZVALG56001', 'AMBEV', 'Cevada', 'ABI VALENTE', '95%', '90', '93,5%', '45', '65,3', 'Aguardando resultadosfalta lançar: pureza, DOSN · em revisão técnica — Padrão aplicável: falta: categoria válida (Básica, C1, C2, S1 ou S2; lançada &quot;—&quot;) · OC não analisada', '20', '20.000']);   // sem pureza lançada
  assert.deepEqual(linhas[1].slice(4, 9), ['—', '—', '—', '—', '—']);
});

test('bloco do relatório continua com sintaxe válida', () => {
  const blocos = [...html.matchAll(/<script type="text\/seedmax-app">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  for (const nome of ['function ldPaginaInverno(', 'function invAnaliseTzTexto(']) {
    const bloco = blocos.find(b => b.includes(nome));
    assert.ok(bloco, nome);
    assert.doesNotThrow(() => new vm.Script(bloco));
  }
});
