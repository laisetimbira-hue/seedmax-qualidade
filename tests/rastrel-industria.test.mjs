// RASTREL: identificação no mapa, destino INDÚSTRIA e gravação de observações (sem navegador).
// Rodar: node --test tests/rastrel-industria.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 'srcdoc="'.length;
const fim = html.indexOf('"', ini);
const mapa = html.slice(ini, fim).replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const pagina = html.slice(0, ini) + html.slice(fim);

function trecho(fonte, a, b) {
  const i = fonte.indexOf(a), j = fonte.indexOf(b, i);
  assert.ok(i >= 0 && j > i, 'trecho ' + a);
  return fonte.slice(i, j);
}
function rodar(codigo, nomes, ctx = {}) {
  vm.createContext(ctx);
  vm.runInContext(codigo + '\nthis.__f={' + nomes.join(',') + '};', ctx);
  return ctx.__f;
}

// ---------------------------------------------------------------- INDÚSTRIA (página-mãe)
const IND = rodar(trecho(pagina, '/* RASTREL_INDUSTRIA_V1', '/* /RASTREL_INDUSTRIA_V1 */'),
  ['bagsAptosIndustria', 'motivoBloqueioIndustria', 'dadosSaidaIndustria', 'normLoteInd']);
const bag = (id, x = {}) => ({ id, lote: '26AB19', numero_bag: '26AB19-' + id, epc: 'E' + id, status: 'em_estoque', localizacao_atual: 'A3B12', ...x });

test('só bags com tag, em estoque, do lote (e da posição, se informada) podem ir para a indústria', () => {
  const bags = [bag('1'), bag('2', { localizacao_atual: 'A3B13' }), bag('3', { status: 'expedido' }),
    bag('4', { status: 'aguardando_tag', epc: null }), bag('5', { status: 'industria' }), bag('6', { lote: '26AB20' }),
    bag('7', { lote: ' 26ab19. ' })];
  assert.deepEqual(IND.bagsAptosIndustria(bags, '26ab19', '').map(b => b.id), ['1', '2', '7']);
  assert.deepEqual(IND.bagsAptosIndustria(bags, '26AB19', 'a3b 12').map(b => b.id), ['1', '7']);
  assert.deepEqual(IND.bagsAptosIndustria(bags, '', ''), []);
});

test('na transação, bag que mudou depois da consulta bloqueia a saída inteira', () => {
  const esp = bag('1');
  assert.equal(IND.motivoBloqueioIndustria(bag('1'), esp), '');
  assert.match(IND.motivoBloqueioIndustria(null, esp), /não encontrado/);
  assert.match(IND.motivoBloqueioIndustria(bag('1', { status: 'expedido' }), esp), /expedido/);
  assert.match(IND.motivoBloqueioIndustria(bag('1', { status: 'industria' }), esp), /industria/);
  assert.match(IND.motivoBloqueioIndustria(bag('1', { epc: 'OUTRA' }), esp), /tag/);
});

test('saída para indústria: status próprio, histórico com autoria; tag e bag preservados', () => {
  const info = { destino: 'Indústria X', obs: 'NF 123', dispositivo: 'App',
    usuario: { nome: 'Maria', email: 'maria@x', uid: 'u1' } };
  const d = IND.dadosSaidaIndustria(bag('1'), info, 'TS');
  assert.equal(d.bag.status, 'industria');
  assert.notEqual(d.bag.status, 'expedido');
  assert.deepEqual(Object.keys(d.bag).sort(), ['atualizado_em', 'saida_industria', 'status']); // não mexe em epc, lote, posição
  assert.equal(d.bag.saida_industria.local_origem, 'A3B12');
  assert.equal(d.bag.saida_industria.operador_email, 'maria@x');
  assert.equal(d.mov.tipo_evento, 'saida_industria');
  assert.equal(d.mov.destino, 'Indústria');
  assert.equal(d.mov.epc, 'E1');
  assert.equal(d.mov.status_anterior, 'em_estoque');
  // campos exigidos pelas regras de movimentacoes
  assert.equal(typeof d.mov.operador, 'string');
  assert.equal(d.mov.criado_em, 'TS');
  assert.equal(d.mov.operador_uid, 'u1');
});

test('fluxo da indústria grava numa transação só, sem apagar nada nem tocar em epcs', () => {
  const fn = trecho(pagina, 'async function confirmarSaidaIndustria(', '</script>');
  assert.match(fn, /db\.runTransaction\(/);
  assert.match(fn, /tx\.update\(refs\[i\], d\.bag\)/);
  assert.match(fn, /tx\.set\(db\.collection\('movimentacoes'\)\.doc\(\), d\.mov\)/);
  assert.doesNotMatch(fn, /delete|collection\('epcs'\)|\.add\(/);
  assert.match(fn, /confirm\(/);
});

test('rótulos, filtro do Extrato e indicador do Estoque conhecem a Indústria', () => {
  assert.match(pagina, /<option value="saida_industria">Indústria<\/option>/);
  assert.match(pagina, /saida_industria:'Saída para indústria'/);
  assert.match(pagina, /id="kIndustria"/);
  assert.match(pagina, /const industria\s+= bags\.filter\(b => b\.status === 'industria'\)/);
  assert.match(pagina, /onclick="abrirSaidaIndustria\(\{\}\)"/);
  assert.match(pagina, /window\.rastrelUsuario = \{ uid: u\.uid/);
});

// ---------------------------------------------------------------- mapa: identificação
const IDENT = rodar('function normLote(c){return String(c==null?"":c).replace(/\\s+/g,"").toUpperCase().replace(/\\.+$/,"");}\n' +
  trecho(app, '/* RASTREL_IDENT_V1', '/* /RASTREL_IDENT_V1 */'), ['categoriasPorLote', 'completarCategoria', 'linhasSlot']);

test('slot do mapa mostra lote, cultivar, categoria e bags em duas linhas', () => {
  const L = IDENT.linhasSlot({ lote: '26AB19', cultivar: 'REPONTE', categoria: 'BS', qtd: '21bb' }, true);
  assert.equal(L.l1, '26AB19'); assert.equal(L.qtd, '21BB'); assert.equal(L.l2, 'REPONTE · BS'); assert.equal(L.selo, true);
  assert.equal(L.titulo, '26AB19 · REPONTE · BS · 21BB');
  const S = IDENT.linhasSlot({ cultivar: 'MIX', qtd: '4BB', tsi: true }, false);
  assert.equal(S.l1, 'MIX'); assert.equal(S.l2, ''); assert.equal(S.qtd, '4BB'); assert.equal(S.trat, 'TSI');
  const H = rodar('function esc(s){return String(s||"").replace(/</g,"&lt;");}\n' + trecho(app, 'function htmlSlot(', '\n}') + '\n}', ['htmlSlot']).htmlSlot(L);
  assert.equal((H.match(/<div/g) || []).length, 2);
  assert.match(H, /26AB19 <span class="sqt">21BB<\/span>/);
  assert.match(H, /REPONTE · BS/);
});

test('cultivar dos bags NFC aparece inteira no mapa', () => {
  assert.equal((app.match(/const nome=\(raw\.split\('—'\)\[1\]\|\|''\)\.trim\(\)\|\|raw\.trim\(\)\|\|'—';/g) || []).length, 2);
});

test('categoria que falta vem dos bags do mesmo lote, só quando é uma só; nunca é inventada', () => {
  const C = IDENT.categoriasPorLote([{ lote: '26S1A', categoria: 'S1' }, { lote: '26S1A', categoria: 'S1' },
    { lote: '26S2B', categoria: 'C1' }, { lote: '26S2B', categoria: 'S2' }, { lote: '26S3C' }]);
  assert.equal(IDENT.completarCategoria({ lote: '26s1a', lotes: ['26s1a'] }, C).categoria, 'S1');
  assert.equal(IDENT.completarCategoria({ lote: '26S1A', lotes: ['26S1A'] }, C).categoria_fonte, 'bags');
  assert.equal(IDENT.completarCategoria({ lote: '26S2B', lotes: ['26S2B'] }, C).categoria, undefined); // duas categorias
  assert.equal(IDENT.completarCategoria({ lote: '26S3C', lotes: ['26S3C'] }, C).categoria, undefined);
  assert.equal(IDENT.completarCategoria({ lote: '26S9Z', lotes: ['26S9Z'] }, C).categoria, undefined);
  assert.equal(IDENT.completarCategoria({ lote: 'X', lotes: ['26S1A', '26S2B'] }, C).categoria, undefined); // pilha mista
  assert.equal(IDENT.completarCategoria({ lote: '26S1A', lotes: ['26S1A'], categoria: 'BS' }, C).categoria, 'BS'); // Excel manda
});

test('pilhas desenhadas a partir dos bags NFC levam a categoria', () => {
  assert.equal((app.match(/categoria:Object\.keys\(l\.cats\)\.join\('\/'\)/g) || []).length, 2);
  assert.equal((app.match(/if\(b\.categoria\)lotes\[k\]\.cats\[/g) || []).length, 2);
});

// ---------------------------------------------------------------- mapa: destinos e histórico
test('Indústria é destino do mapa, ao lado de Expedição e Transformação', () => {
  const D = rodar(trecho(app, 'const DESTINOS', '\n'), ['DESTINOS']).DESTINOS;
  assert.deepEqual([...D], ['Expedição', 'Transformação', 'Indústria', 'Tratamento']);
});

const MOV = rodar(trecho(app, '/* RASTREL_MOV_V2 —', '/* /RASTREL_MOV_V2 */'), ['filtrarMovs', 'totaisMovs']);
test('histórico do mapa filtra por destino e texto e soma por destino', () => {
  const movs = [{ destino: 'Indústria', lote: '26AB19', qtd: 5, unidade: 'BB', operador: 'Maria' },
    { destino: 'Expedição', lote: '26AB19', qtd: 3, unidade: 'BB' }, { destino: 'Indústria', lote: '27X', qtd: 2 }];
  assert.equal(MOV.filtrarMovs(movs, { dest: 'Indústria' }).length, 2);
  assert.equal(MOV.filtrarMovs(movs, { q: 'maria' }).length, 1);
  assert.equal(MOV.filtrarMovs(movs, { dest: 'Expedição', q: '26ab' }).length, 1);
  assert.deepEqual({ ...MOV.totaisMovs(movs) }, { 'Indústria|BB': 7, 'Expedição|BB': 3 });
});

test('Indústria de lote com tag NFC vai para o fluxo de tags (não desconta pelo mapa)', () => {
  assert.match(app, /if\(dest==='Indústria'&&\(sel\.p\.live\|\|sel\.p\.tagExcel\)\)\{abrirIndustriaNFC\(sel\);return;\}/);
  assert.match(trecho(app, 'function abrirIndustriaNFC(', '\n}'), /window\.parent\.abrirSaidaIndustria/);
});

test('saída do mapa físico registra o usuário logado', () => {
  assert.match(trecho(app, 'function criarEventoFisico(', 'async function transacaoMapaFisico('), /\.\.\.autorEvento\(\)/);
  assert.match(trecho(app, 'function autorEvento(', '\n}'), /rastrelUsuarioAtual/);
});

test('observação grava só a própria chave; nada mais regrava a lista de movimentações', () => {
  const persist = trecho(app, 'function persist(', '\n');
  assert.doesNotMatch(persist, /collection|movs/);
  const obs = trecho(app, 'function editarObs(', 'function pilhaCard(');
  assert.doesNotMatch(obs, /persist\(/);
  assert.match(obs, /salvarNota\(key,/);
  const nota = trecho(app, 'function salvarNota(', '\n}');
  assert.match(nota, /ref\.update\(new fs\.FieldPath\('notas',key\)/);
  assert.doesNotMatch(nota, /movs/);
  const anexar = trecho(app, 'function anexarMov(', '\n}');
  assert.match(anexar, /runTransaction/);
  assert.match(anexar, /movs:\[evento,\.\.\.antigo\]/);
  assert.doesNotMatch(trecho(app, 'async function registrarMov(', 'function setView('), /persist\(/);
});
