// Status de qualidade do Inverno (invStatusQualidade): Germinação, Vigor (quando analisado), Pureza, DOSN e
// Outras Cultivares (OC) juntos; nenhum resultado bom compensa um parâmetro reprovado. Sem navegador. Rodar: node --test tests/tela-status-qualidade-inverno.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function trecho(ini, fim) {
  const a = html.indexOf(ini), b = html.indexOf(fim, a + 1);
  assert.ok(a > 0 && b > a, 'trecho não encontrado: ' + ini);
  return html.slice(a, b);
}
function carregar() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nthis.f = { invStatusQualidade, invStatusTxt, invSelo, invStatusCelula, INV_STATUS_OPCOES, invConformidadeSementes };', ctx);
  return ctx.f;
}
const f = carregar();
const st = l => f.invStatusQualidade(l);
function carregarPadroes() {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nthis.p = { CEVADA: CEVADA_IN45, TRIGO: TRIGO_IN45, ERVILHA: ERVILHA_IN45 };', ctx);
  return ctx.p;
}
// aveia branca forrageira (PGA0155, RNC) S2: pureza mínima 96% (IN 44/2016 alterada pela IN 31/2025).
// MASSA (g) 600 = massa da DOSN confirmada (referência da norma); sem ela a DOSN fica em Revisão técnica.
const aveia = (germ, vigor, pureza, extra = {}) => ({
  lote: 'X', cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', germinacao: germ,
  analises: { ...(vigor != null ? { 'OFICIAL VIGOR': vigor } : {}), ...(pureza != null ? { 'PUREZA': pureza } : {}), 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600 },
  ...extra,
});
const semMassa = l => { const a = { ...l.analises }; delete a['MASSA (g)']; return { ...l, analises: a }; };

const pgwBase = { cultura: 'AVEIA BRANCA', cultivar: 'IMPACTA', categoria: 'S2', germinacao: 95, vigor: 90,
  analises: { 'PUREZA': 99.8, 'OUTRAS ESPECIES': 162 }, observacao: '30 Brassica rapa + 126 Avena fatua + 6 trigos' };

test('germinação: ≥ 90% atende, 80 a 89,9% condicional, < 80% reprova', () => {
  assert.equal(st(aveia(90, 85, 99)).status, 'Aprovado');
  assert.equal(st(aveia(89.9, 85, 99)).status, 'Condicional');
  assert.equal(st(aveia(80, 85, 99)).status, 'Condicional');
  assert.equal(st(aveia(79.9, 85, 99)).status, 'Reprovado');
  assert.match(st(aveia(85, 85, 99)).motivo, /^Germinação: 85% \(80 a 89,9%: condicional\)/);
});

test('vigor (quando analisado): ≥ 80% atende, < 80% reprova mesmo com germinação alta; sem vigor, segue sem ele', () => {
  assert.equal(st(aveia(98, 80, 99)).status, 'Aprovado');
  const r = st(aveia(98, 79.9, 99));
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /^Vigor: 79,9% \(abaixo de 80%\)/);
  assert.ok(!/Germinação/.test(r.motivo), 'o motivo mostra só o que reprovou');
  assert.equal(st(aveia(95, null, 99)).status, 'Aprovado');
  assert.match(st(aveia(95, null, 99)).motivo, / · Vigor não analisado/);
  assert.equal(st(aveia(85, null, 99)).status, 'Condicional');
  assert.equal(st(aveia(70, null, 99)).status, 'Reprovado');
});

test('regra fundamental: germinação e vigor 100% não compensam Pureza, DOSN ou OC reprovados', () => {
  const pu = st(aveia(100, 100, 95.9));
  assert.equal(pu.status, 'Reprovado');
  assert.match(pu.motivo, /^Pureza: 95,9% · mínimo 96,0%/);
  const dosn = st({ ...pgwBase, germinacao: 100, vigor: 100, analises: { ...pgwBase.analises, 'MASSA (g)': 600 } });
  assert.equal(dosn.status, 'Reprovado');
  assert.match(dosn.motivo, /^DOSN: 126 Avena fatua \(aveia selvagem\) — nociva tolerada · limite S2: 12 em 600 g/);
  const varios = st(aveia(100, 70, 90));
  assert.equal(varios.status, 'Reprovado');
  assert.match(varios.motivo, /^Vigor: 70% \(abaixo de 80%\); Pureza: 90% · mínimo 96,0%/);   // todos os responsáveis
});

test('reprovação confirmada aparece na hora, mesmo com outros resultados pendentes', () => {
  const r = st({ ...pgwBase, germinacao: null, vigor: null, analises: { ...pgwBase.analises, 'MASSA (g)': 600 } });
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /^DOSN: 126 Avena fatua/);
  const g = st(aveia(70, null, null));
  assert.equal(g.status, 'Reprovado');
  assert.match(g.motivo, /^Germinação: 70% \(abaixo de 80%\)/);
});

test('Pureza, DOSN e OC diferenciados no motivo e nos itens', () => {
  const r = st(aveia(95, 85, 99, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600, 'OUTRAS CULTIVARES': 0 } }));
  assert.equal(r.status, 'Aprovado');
  assert.deepEqual(JSON.parse(JSON.stringify(r.itens.map(i => i.det))), ['Germinação', 'Vigor', 'Pureza', 'DOSN', 'OC']);
  assert.match(r.motivo, /Pureza: 99% · mínimo 96,0%; DOSN: nenhuma semente de outra espécie; OC: nenhuma semente/);
});

test('OC: só quando analisada; sem limite numérico na norma da aveia → acima de zero vai para Revisão técnica', () => {
  const sem = st(aveia(95, 85, 99));
  assert.equal(sem.status, 'Aprovado');
  assert.match(sem.motivo, / · OC não analisada$/);
  const oc = st(aveia(95, 85, 99, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600, 'OUTRAS CULTIVARES': 3 } }));
  assert.equal(oc.status, 'Revisão técnica');
  assert.match(oc.motivo, /^OC: 3 sementes · sem limite de semente no Anexo II: avaliação técnica/);
});

test('DOSN é obrigatória: sem ela, nunca aprovado', () => {
  const l = { cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', germinacao: 95, vigor: 90, analises: { 'PUREZA': 99 } };
  const r = st(l);
  assert.equal(r.status, 'Aguardando resultados');
  assert.match(r.motivo, /^falta lançar: DOSN/);
});

test('pureza: mínimo do padrão da cultura, aptidão e categoria', () => {
  assert.equal(st(aveia(95, 85, 96)).status, 'Aprovado');                       // S2 forrageira: 96%
  assert.equal(st(aveia(95, 85, 97.9, { categoria: 'C1' })).status, 'Reprovado');   // C1: 98%
  assert.equal(st(aveia(95, 85, 98, { categoria: 'C1' })).status, 'Aprovado');
});

test('sem padrão cadastrado (cultura, aptidão ou categoria): Revisão técnica dizendo o que falta, sem presumir limites', () => {
  const tcl = st({ cultura: 'Cultura Sem Padrão', categoria: 'S1', germinacao: 95, vigor: 90, analises: { 'PUREZA': 99.9, 'OUTRAS ESPECIES': 0 } });
  assert.equal(tcl.status, 'Revisão técnica');
  assert.match(tcl.motivo, /Pureza: 99,9%: sem padrão de pureza cadastrado para Cultura Sem Padrão; DOSN: 0 sementes · falta: padrão de DOSN cadastrado para Cultura Sem Padrão/);
  const cat = st(aveia(95, 85, 99, { categoria: 'XYZ' }));
  assert.match(cat.motivo, /Pureza: 99% · falta: padrão aplicável \(aptidão e categoria\) para definir o mínimo; Padrão aplicável: falta: categoria válida \(Básica, C1, C2, S1 ou S2; lançada "XYZ"\)/);
  assert.match(st(aveia(95, 85, 99, { cultivar: 'URS CORONA' })).motivo, /Padrão aplicável: falta: aptidão da cultivar "URS CORONA" conferida no RNC/);
  assert.equal(st(aveia(95, 85, 99, { cultivar: 'URS CORONA' })).status, 'Revisão técnica');   // aptidão não conferida
  assert.equal(st(aveia(95, 85, 99, { categoria: 'XYZ' })).status, 'Revisão técnica');          // categoria sem padrão
});

test('falta resultado obrigatório: Aguardando resultados, nunca aprovado', () => {
  assert.equal(st(aveia(95, 85, null)).motivo, 'falta lançar: pureza · OC não analisada');
  const nada = st({ cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1', germinacao: null, analises: {} });
  assert.equal(nada.status, 'Aguardando resultados');
  assert.equal(nada.motivo, 'falta lançar: germinação, pureza, DOSN · Vigor não analisado · OC não analisada');
  assert.equal(st({ cultura: 'Ervilha', categoria: 'S1', germinacao: 97, vigor: 95, analises: {} }).status, 'Aguardando resultados');
  // pendência essencial (27AB01–09: "semente nociva" sem espécie) vem antes de Aguardando:
  // Revisão técnica, dizendo o que falta e o que ainda falta lançar (a massa vem da RAS: não é mais pendência)
  const ab = semMassa(aveia(null, null, 99.4, { analises: { 'PUREZA': 99.4, 'OUTRAS ESPECIES': 2 }, observacao: '1 semente nociva + 1 outra semente' }));
  assert.equal(st(ab).status, 'Revisão técnica');
  assert.equal(st(ab).motivo, 'DOSN: falta: espécie e classe (cultivada, silvestre, nociva tolerada ou proibida) de: 1 × semente nociva (espécie e tipo não informados) + 1 × outra semente (espécie não informada) · falta lançar: germinação · Vigor não analisado · OC não analisada');
  assert.deepEqual(JSON.parse(JSON.stringify(st(ab).pendencias)), ['identificar espécies']);
  // cultura sem categoria: Revisão técnica (confirmar categoria), mesmo sem resultados
  assert.equal(st({ cultura: 'Ervilha', germinacao: 97, vigor: 95, analises: {} }).status, 'Revisão técnica');
});

test('DOSN sem MASSA (g): massa automática pela espécie e finalidade (forrageira 600 g; grão 1.000 g da RAS)', () => {
  // forrageira (PGA0155): contagem zero na amostra da norma → DOSN conforme, sem lançar massa
  assert.equal(st(semMassa(aveia(95, 85, 99))).status, 'Aprovado');
  // PGW IMPACTA (forrageira): 126 Avena fatua > 12 em 600 g → Reprovado — DOSN
  assert.equal(st(pgwBase).rotulo, 'Reprovado — DOSN');
  assert.equal(st({ ...pgwBase, analises: { ...pgwBase.analises, 'MASSA (g)': 1000 } }).status, 'Revisão técnica');   // 1.000 g lançada: excepcional
  // 27AB10 (forrageira S2): 80 sementes > soma dos máximos (36) em qualquer classificação → Reprovado — DOSN
  const ab10 = semMassa(aveia(95, 85, 99.9, { analises: { 'PUREZA': 99.9, 'OUTRAS ESPECIES': 80 }, observacao: '38 semente nociva + 42 outra semente' }));
  assert.equal(st(ab10).rotulo, 'Reprovado — DOSN');
  // aveia branca comum (grão, IN 45): 1.000 g da RAS, nunca 600 g — cultivar FICTÍCIA só neste teste
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext((trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' + trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------'))
    .replace("  cultivares: {\n", "  cultivares: {\n    'GRAO FICTICIA': { aptidao: 'graos', especie: 'Avena sativa L.', registro: 0 },\n") +
    '\nfunction pesoLoteInverno() { return {}; }\nthis.g = { invConformidadeSementes, invStatusQualidade };', ctx);
  const G = (obs, oe) => ({ cultura: 'Aveia Branca', cultivar: 'GRAO FICTICIA', categoria: 'S2', germinacao: null, analises: { 'PUREZA': 99, 'OUTRAS ESPECIES': oe }, observacao: obs });
  const grao = ctx.g.invConformidadeSementes(G(null, 0));
  assert.equal(grao.aptidao, 'graos');
  assert.match(grao.itens.find(i => i.det === 'Massa da amostra (referência)').txt, /^massa analisada = RAS \(MAPA, 2009\), Quadro 1\.2, Avena sativa L\.: pureza 120 g; DOSN 1\.000 g; igual à referência da norma \(DOSN 1\.000 g\)$/);
  // IN 45 Anexo VI, S2: nociva tolerada máx. 3 em 1.000 g → 4 Avena fatua reprova na hora (sem germinação)
  assert.equal(ctx.g.invStatusQualidade(G('4 Avena fatua', 4)).rotulo, 'Reprovado — DOSN');
  assert.equal(ctx.g.invStatusQualidade(G('3 Avena fatua', 3)).status, 'Aguardando resultados');
  // pureza (%) abaixo do mínimo reprova pelo próprio percentual
  const pu = st(semMassa(aveia(95, 85, 90)));
  assert.equal(pu.status, 'Reprovado');
  assert.match(pu.motivo, /^Pureza: 90%/);
});

test('identificação insuficiente na DOSN (27AB04) → Revisão técnica', () => {
  const r = st(aveia(95, 85, 99.5, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99.5, 'OUTRAS ESPECIES': 9, 'MASSA (g)': 600 }, observacao: '9 semente nociva' }));
  assert.equal(r.status, 'Revisão técnica');
  assert.match(r.motivo, /^DOSN: falta: espécie e classe \(cultivada, silvestre, nociva tolerada ou proibida\) de: 9 × semente nociva/);
});

test('germinação do padrão da norma (não conferido na IN 44/31) não bloqueia: vale a regra 90/80%', () => {
  assert.equal(st(aveia(92, 85, 99)).status, 'Aprovado');
});

test('vigor: campo do robô (PGW), coluna oficial preferida, valores ambíguos ou inválidos em revisão', () => {
  assert.equal(st(aveia(95, null, 99, { vigor: 85 })).status, 'Aprovado');
  const ambos = aveia(95, null, 99, { analises: { 'VIGOR UCS %': 70, 'OFICIAL VIGOR': 85, 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600 } });
  assert.equal(st(ambos).status, 'Aprovado');
  assert.equal(st(aveia(95, 0.85, 99)).status, 'Revisão técnica');
  assert.equal(st(aveia(95, 0.85, 99, { analises_pct: ['OFICIAL VIGOR'] })).status, 'Aprovado');
  assert.equal(st(aveia(95, 'n/d', 99)).status, 'Revisão técnica');
  assert.equal(st(aveia(95, '85,5', 99)).status, 'Aprovado');
  assert.equal(st(aveia(150, 85, 99)).status, 'Revisão técnica');
});

test('o antigo "status" do robô é ignorado e os dados não são alterados', () => {
  const l = aveia(70, 85, 99, { status: 'Aprovado' });
  const copia = JSON.stringify(l);
  assert.equal(st(l).status, 'Reprovado');
  assert.equal(JSON.stringify(l), copia);
  assert.equal(st(aveia(95, 85, 99, { status: 'Reprovado' })).status, 'Aprovado');
});

test('motivo na tabela e nos PDFs (sem abrir o parecer)', () => {
  assert.match(html, /<td class="inv-status-curto">\$\{invStatusCelulaCurta\(l\)\}<\/td>/);
  assert.equal((html.match(/' \+ ldStatusLista\(l\) \+ '/g) || []).length, 2);     // listas dos PDFs (Inverno e Serviço)
  assert.match(html, /<tr><td>Motivo do status<\/td><td class="n">' \+ ldEsc\(sq\.motivo\)/);
});

test('selo e célula: classe por status, motivo visível e texto escapado', () => {
  const cases = [[aveia(95, 85, 99), 'ok'], [aveia(85, 85, 99), 'cond'], [aveia(70, 85, 99), 'no'],
    [aveia(95, 85, 99, { cultivar: 'URS CORONA' }), 'rev'], [aveia(95, 85, null), 'pend']];
  for (const [l, cls] of cases) assert.match(f.invSelo(l), new RegExp('^<span class="inv-selo ' + cls + '" title="'));
  const c = f.invStatusCelula(aveia(95, 85, 99, { cultivar: '<img src=x>' }));
  assert.ok(!c.includes('<img') && c.includes('&lt;img'));
  assert.match(c, /<span class="inv-st-motivo rev">/);
  assert.deepEqual([...f.INV_STATUS_OPCOES], ['Aprovado', 'Condicional', 'Reprovado', 'Revisão técnica', 'Aguardando resultados']);
});

test('tela: "Status interno" saiu; filtros, rodapé e atalhos usam o status de qualidade', () => {
  assert.ok(!/status interno/i.test(html));
  assert.ok(!/\bl\.status\s*[!=]==?\s*'(Aprovado|Reprovado)'/.test(trecho('// -------- PESO DO LOTE (Inverno) --------', '// -------- LOTES DETALHADOS --------')));
  for (const id of ['inverno-lotes-status', 'inv-pgw-status']) {
    const sel = html.slice(html.indexOf('id="' + id + '"'), html.indexOf('</select>', html.indexOf('id="' + id + '"')));
    for (const s of ['Aprovado', 'Condicional', 'Reprovado', 'Revisão técnica', 'Aguardando resultados']) assert.ok(sel.includes('value="' + s + '"'), id + ' ' + s);
    assert.ok(!sel.includes('value="Pendente"'), id);
  }
  assert.match(html, /st\.value = 'Aguardando resultados'; filterInvernoLotes\(\)/);
  assert.match(html, /germinação ≥ 90%, pureza ≥ mínimo do padrão e vigor ≥ 80% quando analisado/);
  assert.ok(!html.includes('GERM_MIN_INVERNO_TXT') && !html.includes('germinação ≥90% = aprovado'));
});

test('Central de Lotes: o script em Node usa a mesma função da tela', () => {
  const lotes = [aveia(95, 85, 99), aveia(85, 85, 99), aveia(70, 85, 99), aveia(95, null, 99), semMassa(aveia(95, 85, 99)), { cultura: 'Cevada', germinacao: 95, vigor: 90, analises: { 'PUREZA': 99 } }];
  const out = JSON.parse(execFileSync('node', [new URL('../scripts/status_qualidade_inverno.mjs', import.meta.url).pathname], { input: JSON.stringify(lotes) }).toString());
  assert.deepEqual(out, lotes.map(l => { const s = st(l); return { status: s.status, motivo: s.motivo }; }));
});

test('bloco do dashboard continua com sintaxe válida', () => {
  const blocos = [...html.matchAll(/<script type="text\/seedmax-app">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(blocos.length);
  for (const b of blocos) assert.doesNotThrow(() => new vm.Script(b));
});

test('PGW IMPACTA (forrageira, DOSN em 600 g): Avena fatua acima do limite → Reprovado — DOSN na hora, com quantidade e limite', () => {
  const r = st(pgwBase);
  assert.equal(r.status, 'Reprovado');
  assert.equal(r.rotulo, 'Reprovado — DOSN');
  assert.equal(r.destaques[0], '126 Avena fatua (aveia selvagem) — nociva tolerada · limite S2: 12 em 600 g');
  assert.match(r.motivo, /^DOSN: 126 Avena fatua \(aveia selvagem\) — nociva tolerada · limite S2: 12 em 600 g/);
  assert.match(f.invStatusCelula(pgwBase), /inv-st-destaque no">⚠ 126 Avena fatua/);
  // mesmo sem germinação nem vigor
  const sem = st({ ...pgwBase, germinacao: null, vigor: null });
  assert.equal(sem.rotulo, 'Reprovado — DOSN');
  assert.equal(sem.destaques[0], r.destaques[0]);
});

// IN 45/2013 (PDF oficial do MAPA): cevada Anexo IX, trigo Anexo XXVII, ervilha Anexo X
const cult = (cultura, categoria, germ, analises, observacao) => ({ cultura, cultivar: 'X', categoria, germinacao: germ, vigor: 90, analises, observacao });
test('IN 45: cevada, trigo e ervilha com padrões próprios por categoria (valores conferidos)', () => {
  const P = JSON.parse(JSON.stringify(carregarPadroes()));
  const col = (pad, k) => ['BÁSICA', 'C1', 'C2', 'S1', 'S2'].map(c => pad.categorias[c][k]);
  assert.deepEqual(col(P.CEVADA, 'germ'), [70, 85, 85, 85, 85]);
  assert.deepEqual(col(P.CEVADA, 'aveia'), [0, 0, 1, 2, 2]);
  assert.deepEqual(col(P.CEVADA, 'outrasEspCult'), [0, 0, 2, 3, 3]);
  assert.deepEqual(col(P.CEVADA, 'silvestre'), [0, 1, 2, 3, 3]);
  assert.deepEqual(col(P.CEVADA, 'nocTolerada'), [0, 1, 2, 3, 3]);
  assert.deepEqual(col(P.TRIGO, 'aveia'), [0, 0, 1, 2, 2]);
  assert.deepEqual(col(P.TRIGO, 'outrasEspCult'), [0, 0, 1, 2, 2]);
  assert.deepEqual(col(P.TRIGO, 'silvestre'), [0, 1, 1, 2, 2]);
  assert.deepEqual(col(P.TRIGO, 'nocTolerada'), [0, 0, 0, 1, 1]);
  assert.deepEqual(col(P.TRIGO, 'germ'), [70, 80, 80, 80, 80]);
  assert.deepEqual(col(P.ERVILHA, 'outrasEspCult'), [0, 0, 1, 1, 1]);
  assert.deepEqual(col(P.ERVILHA, 'silvestre'), [0, 1, 1, 1, 1]);
  assert.deepEqual(col(P.ERVILHA, 'nocTolerada'), [0, 1, 1, 1, 1]);
  for (const k of ['CEVADA', 'TRIGO', 'ERVILHA']) {
    assert.deepEqual(col(P[k], 'pureza'), [98, 98, 98, 98, 98], k);
    assert.deepEqual(col(P[k], 'nocProibida'), [0, 0, 0, 0, 0], k);
  }
  assert.deepEqual([P.CEVADA.massaRefG, P.TRIGO.massaRefG, P.ERVILHA.massaRefG],
    [{ pureza: 120, cultSilv: 1000, nocivas: 1000 }, { pureza: 120, cultSilv: 1000, nocivas: 1000 }, { pureza: 900, cultSilv: 1000, nocivas: 1000 }]);
});

test('IN 45: aprovação exige todos os parâmetros conformes; DOSN reprova com massa confirmada', () => {
  const ok = { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 1000 };
  assert.equal(st(cult('Cevada', 'S1', 95, ok)).status, 'Aprovado');
  assert.equal(st(cult('Trigo', 'C2', 95, ok)).status, 'Aprovado');
  assert.equal(st(cult('Ervilha', 'S2', 95, ok)).status, 'Aprovado');
  assert.equal(st(cult('Cevada', 'S1', 95, { ...ok, 'PUREZA': 97.9 })).status, 'Reprovado');          // pureza 98%
  const av = st(cult('Cevada', 'S1', 100, { ...ok, 'OUTRAS ESPECIES': 3 }, '3 aveia preta'));          // aveia S1: 2
  assert.equal(av.status, 'Reprovado');
  assert.match(av.motivo, /^DOSN: 3 aveia preta — outra espécie cultivada: aveia · limite S1: 2 em 1\.000 g/);
  assert.equal(st(cult('Cevada', 'S1', 95, { ...ok, 'OUTRAS ESPECIES': 2 }, '2 aveia preta')).status, 'Aprovado');
  const tf = st(cult('Trigo', 'S2', 100, { ...ok, 'OUTRAS ESPECIES': 2 }, '2 aveia selvagem'));         // nociva tolerada S2: 1
  assert.equal(tf.status, 'Reprovado');
  assert.match(tf.motivo, /^DOSN: 2 Avena fatua \(aveia selvagem\) — nociva tolerada · limite S2: 1 em 1\.000 g/);
  assert.equal(st(cult('Ervilha', 'C1', 100, { ...ok, 'OUTRAS ESPECIES': 1 }, '1 trigo')).status, 'Reprovado');   // cultivada C1: 0
  // a própria espécie do lote não é "outra espécie": sem classe → revisão
  assert.equal(st(cult('Cevada', 'S1', 95, { ...ok, 'OUTRAS ESPECIES': 1 }, '1 cevada')).status, 'Revisão técnica');
});

test('IN 45: germinação abaixo do mínimo da norma reprova, mesmo na faixa interna condicional', () => {
  const ok = { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 1000 };
  const r = st(cult('Cevada', 'S1', 83, ok));                                                          // cevada C1–S2: 85%
  assert.equal(r.status, 'Reprovado');
  assert.equal(r.motivo, 'Germinação: 83% · mínimo 85% (IN 45)');
  assert.equal(st(cult('Cevada', 'S1', 87, ok)).status, 'Condicional');                                // ≥ 85 e < 90
  assert.equal(st(cult('Trigo', 'S1', 83, ok)).status, 'Condicional');                                 // trigo: 80%
});

test('IN 45 (cevada, trigo, ervilha, aveia de grão): DOSN da RAS = amostra da norma (1.000 g) → excesso reprova na hora, sem lançar massa', () => {
  const r = st(cult('Cevada', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 5 }, '5 Avena fatua'));
  assert.equal(r.status, 'Reprovado');
  assert.equal(r.rotulo, 'Reprovado — DOSN');
  assert.deepEqual(JSON.parse(JSON.stringify(r.destaques)), ['5 Avena fatua (aveia selvagem) — nociva tolerada · limite S1: 3 em 1.000 g']);
  // mesmo sem germinação nem vigor
  assert.equal(st(cult('Trigo', 'S2', null, { 'PUREZA': 99, 'OUTRAS ESPECIES': 2 }, '2 Avena fatua')).rotulo, 'Reprovado — DOSN');
  // ervilha: pureza em 900 g e DOSN em 1.000 g (RAS); dentro dos máximos → aprova
  const erv = f.invConformidadeSementes(cult('Ervilha', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 1 }, '1 trigo'));
  assert.equal(erv.itens.find(i => i.det === 'Massa da amostra (referência)').txt,
    'massa analisada = RAS (MAPA, 2009), Quadro 1.2, Pisum sativum L.: pureza 900 g; DOSN 1.000 g; igual à referência da norma (DOSN 1.000 g)');
  assert.equal(st(cult('Ervilha', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 1 }, '1 trigo')).status, 'Aprovado');
});

test('OC: nenhuma norma de inverno cadastrada fixa limite; analisada e acima de zero → Revisão técnica', () => {
  const base = { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 1000 };
  const r = st(cult('Ervilha', 'S1', 95, { ...base, 'OUTRAS CULTIVARES': 2 }));
  assert.equal(r.status, 'Revisão técnica');
  assert.match(r.motivo, /^OC: 2 sementes · a IN 45\/2013, Anexo X, não fixa limite de sementes de outras cultivares: avaliação técnica/);
  assert.equal(st(cult('Ervilha', 'S1', 95, { ...base, 'OUTRAS CULTIVARES': 0 })).status, 'Aprovado');
  assert.match(st(cult('Ervilha', 'S1', 95, base)).motivo, / · OC não analisada$/);
});

test('lotes reais de cevada e ervilha sem pureza nem DOSN: Aguardando resultados (nunca aprovados)', () => {
  const cev = st({ cultura: 'Cevada', cultivar: 'ABI VALENTE', categoria: 'BÁSICA', germinacao: null,
    analises: { 'UMIDADE': 11.87, 'PMS': 43.6, 'TETRAZOLIO VIABILIDADE': 100, 'PH': 42.11 } });
  assert.equal(cev.motivo, 'falta lançar: germinação, pureza, DOSN · Vigor não analisado · OC não analisada');
  const erv = st({ cultura: 'Ervilha', cultivar: 'IAPAR 83', categoria: 'S1', germinacao: 97, vigor: 95, analises: { 'UMIDADE': 11.8 }, observacao: '443kg' });
  assert.equal(erv.status, 'Aguardando resultados');
  assert.equal(erv.motivo, 'falta lançar: pureza, DOSN · OC não analisada');
});

test('prioridade: reprovação confirmada em Pureza, DOSN, Germinação ou Vigor aparece na hora, com o parâmetro no rótulo', () => {
  // pureza abaixo do mínimo, sem germinação, vigor nem DOSN
  const pu = st(aveia(null, null, 90, { analises: { 'PUREZA': 90 } }));
  assert.equal(pu.status, 'Reprovado');
  assert.equal(pu.rotulo, 'Reprovado — Pureza');
  assert.match(pu.motivo, /^Pureza: 90% · mínimo 96,0%/);
  // DOSN confirmada (massa 600 g), sem germinação nem vigor
  const dosn = st({ ...pgwBase, germinacao: null, vigor: null, analises: { ...pgwBase.analises, 'MASSA (g)': 600 } });
  assert.equal(dosn.rotulo, 'Reprovado — DOSN');
  // DOSN confirmada com pureza ainda não lançada
  const semPu = st({ ...pgwBase, germinacao: null, vigor: null, analises: { 'OUTRAS ESPECIES': 162, 'MASSA (g)': 600 } });
  assert.equal(semPu.rotulo, 'Reprovado — DOSN');
  // germinação ou vigor reprovados com o resto pendente
  assert.equal(st({ cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', germinacao: 70, analises: {} }).rotulo, 'Reprovado — Germinação');
  assert.equal(st({ cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', germinacao: null, vigor: 60, analises: {} }).rotulo, 'Reprovado — Vigor');
  // vários parâmetros: todos no rótulo
  assert.equal(st(aveia(100, 100, 90, { analises: { 'PUREZA': 90, 'OUTRAS ESPECIES': 162, 'MASSA (g)': 600 }, observacao: pgwBase.observacao })).rotulo, 'Reprovado — Pureza, DOSN');
  // selo da tabela, lista e página do PDF mostram o rótulo
  assert.match(f.invSelo(aveia(null, null, 90, { analises: { 'PUREZA': 90 } })), />Reprovado — Pureza<\/span>$/);
  assert.equal((html.match(/ldEsc\(sq\.rotulo\)/g) || []).length, 2);
  assert.match(html, /'<b class="ldp-st-txt ' \+ s\.classe \+ '">' \+ ldEsc\(s\.rotulo\)/);
});

test('suspeita sem massa equivalente à da norma ou sem limite normativo não reprova', () => {
  // MASSA (g) lançada diferente da amostra da norma (análise excepcional): excesso sem conclusão
  const sus = st({ ...pgwBase, germinacao: null, vigor: null, analises: { ...pgwBase.analises, 'MASSA (g)': 1000 } });
  assert.notEqual(sus.status, 'Reprovado');
  assert.equal(sus.rotulo, 'Revisão técnica');
  assert.match(sus.motivo, /reprovação não confirmada · falta: confirmação da massa analisada \(lançada 1\.000 g; referência DOSN 600 g para nocivas e 60 g para cultivadas e silvestres\)/);
  const lim = st({ cultura: 'Cultura Sem Padrão', categoria: 'S1', germinacao: 95, vigor: 90, analises: { 'PUREZA': 50, 'OUTRAS ESPECIES': 40 } });
  assert.equal(lim.status, 'Revisão técnica');                             // sem padrão: nada reprovado
  const oc = st(aveia(95, 85, 99, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600, 'OUTRAS CULTIVARES': 50 } }));
  assert.equal(oc.status, 'Revisão técnica');                              // OC sem limite normativo
  // Condicional, Aguardando e Revisão técnica mantêm o rótulo sem parâmetros
  assert.equal(st(aveia(85, 85, 99)).rotulo, 'Condicional');
  assert.equal(st(aveia(95, 85, 99)).rotulo, 'Aprovado');
});

// ---- Lotes Detalhados (Inverno): apresentação compacta; a regra é a mesma (invStatusQualidade) ----
function carregarTabela() {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +   // inclui o rótulo curto
    '\nfunction pesoLoteInverno(l) { return { bags: 10, kg: 12000 }; }\nfunction invFmtKg(kg) { return kg == null ? "—" : Number(kg).toLocaleString("pt-BR") + " kg"; }' +
    '\nthis.f = { invStatusCurto, invStatusCelulaCurta, invDetalheLote, invStatusQualidade };', ctx);
  return ctx.f;
}
test('tabela compacta: cinco status com motivo curto, sem textos técnicos na célula', () => {
  const t = carregarTabela(), curto = l => t.invStatusCurto(t.invStatusQualidade(l));
  assert.equal(curto(aveia(95, 85, 99)), 'Aprovado');
  assert.equal(curto(aveia(85, 85, 99)), 'Condicional — Germinação');
  assert.equal(curto(aveia(null, null, 90, { analises: { 'PUREZA': 90 } })), 'Reprovado — Pureza');
  assert.equal(curto({ ...pgwBase, analises: { ...pgwBase.analises, 'MASSA (g)': 600 } }), 'Reprovado — DOSN');
  assert.equal(curto({ ...pgwBase, germinacao: null, vigor: null }), 'Reprovado — DOSN');
  assert.equal(curto({ ...pgwBase, analises: { ...pgwBase.analises, 'MASSA (g)': 1000 } }), 'Revisão técnica — DOSN — confirmar massa');
  assert.equal(curto(aveia(null, 85, 99)), 'Aguardando germinação');
  assert.equal(curto({ cultura: 'Cevada', categoria: 'BÁSICA', germinacao: null, analises: {} }), 'Aguardando germinação, pureza e DOSN');
  assert.equal(curto(pgwBase), 'Reprovado — DOSN');
  assert.equal(curto(aveia(95, 85, 99, { cultivar: 'URS CORONA' })), 'Revisão técnica — confirmar aptidão (RNC)');   // sem aptidão: nada avaliável
  assert.equal(curto(aveia(95, 85, 99, { categoria: 'XYZ' })), 'Revisão técnica — confirmar categoria');
  assert.equal(curto(semMassa(aveia(95, 85, 99, { analises: { 'PUREZA': 99, 'OUTRAS ESPECIES': 9 }, observacao: '9 semente nociva' }))), 'Revisão técnica — DOSN — identificar espécies');
  // célula: selo curto + no máximo um aviso de uma linha; motivo completo só no title e em "Ver detalhes"
  const cel = t.invStatusCelulaCurta({ ...pgwBase, germinacao: null, vigor: null, analises: { ...pgwBase.analises, 'MASSA (g)': 1000 } });
  // selo só com o status + frase curta; aviso de uma linha (a própria revisão já diz que não está confirmado)
  assert.match(cel, /<span class="inv-selo rev">Revisão técnica<\/span><span class="inv-st-curto rev"><span class="inv-st-sep"> · <\/span>DOSN — confirmar massa<\/span><\/span><span class="inv-st-aviso rev" title="[^"]*">⚠ 126 Avena fatua · limite 12<\/span>$/);
  const agu = t.invStatusCelulaCurta({ cultura: 'Cevada', categoria: 'BÁSICA', germinacao: null, analises: {} });
  assert.match(agu, /<span class="inv-selo pend"><svg[^]*<\/svg>Aguardando<\/span><span class="inv-st-curto pend"><span class="inv-st-sep"> · <\/span>germinação, pureza e DOSN<\/span>/);
  assert.match(t.invStatusCelulaCurta(aveia(95, 85, 99)), /<span class="inv-selo ok">Aprovado<\/span><\/span>$/);
  assert.ok(!/inv-st-motivo|falta:|referência DOSN/.test(cel.replace(/title="[^"]*"/g, '')), 'sem texto técnico visível na célula');
  const rep = t.invStatusCelulaCurta({ ...pgwBase, analises: { ...pgwBase.analises, 'MASSA (g)': 600 } });
  assert.match(rep, /<span class="inv-selo no">Reprovado<\/span><span class="inv-st-curto no"><span class="inv-st-sep"> · <\/span>DOSN<\/span><\/span><span class="inv-st-aviso no"[^>]*>⚠ 126 Avena fatua · limite 12<\/span>$/);
  // ainda sem germinação (Aguardando) a contagem acima do limite aparece como "não confirmado"
  const semDosnConf = t.invStatusCelulaCurta({ ...pgwBase, analises: { ...pgwBase.analises, 'MASSA (g)': 1000 }, germinacao: null });
  assert.match(semDosnConf, /Revisão técnica/);
  assert.equal(t.invStatusCelulaCurta(aveia(95, 85, 99)).includes('inv-st-aviso'), false);
});
test('"Ver detalhes": motivo completo, destaques, parecer normativo aberto e outras análises', () => {
  const t = carregarTabela();
  const d = t.invDetalheLote({ ...pgwBase, germinacao: null, vigor: null, data: '01/10/2026', analises: { ...pgwBase.analises, 'UMIDADE': 12 } });
  assert.match(d, /<h5>Status de qualidade<\/h5><p><b class="inv-det-st no">Reprovado — DOSN<\/b><\/p><p>DOSN: 126 Avena fatua \(aveia selvagem\) — nociva tolerada · limite S2: 12 em 600 g;/);
  assert.match(d, /<li>⚠ 126 Avena fatua \(aveia selvagem\) — nociva tolerada · limite S2: 12 em 600 g<\/li>/);
  assert.match(d, /<details class="inv-conf" open>/);
  assert.match(d, /UMIDADE/);
  assert.match(d, /Categoria: S2 · 12.000 kg · Bags: 10 · Data: 01\/10\/2026/);
  // na página: botão por linha e linha de detalhes oculta; sem a coluna de parecer nem "Outras análises" na tabela
  const ini = html.indexOf('function renderInvernoLotesTable'), corpo = html.slice(ini, html.indexOf('// -------- CULTIVARES --------', ini));
  assert.match(corpo, /<button type="button" class="inv-det-btn" aria-expanded="false" onclick="invToggleDetalhe\(this\)">Ver detalhes<\/button>/);
  assert.ok(!/invConformidadeHtml\(l\)|invAnalisesOutras\(l|invStatusCelula\(l\)/.test(corpo));
  assert.match(corpo, /invStatusCelulaCurta\(l\)/);
});

test('casos reais: 27AB10 e PGWS226002B (forrageira, DOSN na amostra da norma, 600 g) → Reprovado — DOSN, mesmo sem germinação e vigor', () => {
  const t = carregarTabela(), curto = l => t.invStatusCurto(t.invStatusQualidade(l));
  // dados como estão no Firestore (leitura de 04/12/2026)
  const ab10 = { lote: '27AB10', cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', germinacao: null,
    analises: { 'UMIDADE': 9.9, 'OFICIAL PMS': 20.49, 'TETRAZOLIO VIABILIDADE': 99, 'PH': 41.2, 'PUREZA': 99.9, 'OUTRAS ESPECIES': 80 }, observacao: '38 semente nociva + 42 outra semente' };
  const b = { lote: 'PGWS226002B', cultura: 'AVEIA BRANCA', cultivar: 'IMPACTA', categoria: 'S2', germinacao: null, vigor: null,
    analises: { 'UMIDADE': 11.5, 'PMS': 31.99, 'TETRAZOLIO VIABILIDADE': 100, 'PH': 42, 'PUREZA': 99.5, 'OUTRAS ESPECIES': 121 }, observacao: '32 Brassica rapa + 88 Avena fatua + 1 trigo' };
  for (const l of [ab10, b]) {
    const s = st(l);
    assert.equal(s.status, 'Reprovado', l.lote);
    assert.equal(curto(l), 'Reprovado — DOSN', l.lote);
    assert.ok(!/1\.000 g|RAS/.test(s.motivo), 'forrageira não usa os 1.000 g da RAS');
    assert.ok(s.itens.some(i => i.det === 'Germinação' && i.sit === 'pendente'), 'germinação ainda não lançada');
  }
  // 27AB10: 80 sementes > soma de todos os máximos da S2 forrageira (10+10+4+12+0 = 36) em qualquer classificação
  assert.match(st(ab10).motivo, /^DOSN: 38 semente nociva .* \+ 42 outra semente .*: acima dos máximos da categoria em qualquer classificação possível/);
  assert.ok(!/reprovação não confirmada/.test(st(ab10).motivo));
  // PGWS226002B: 88 Avena fatua > 12 em 600 g
  assert.equal(st(b).avisos[0], '88 Avena fatua · limite 12');
});

test('Beneficiamento PGW: STATUS curto, resultados em colunas e "Ver detalhes" na tabela e no cartão do celular', () => {
  const ini = html.indexOf('function filterInvernoBenef()'), corpo = html.slice(ini, html.indexOf('function toggleInvernoBenef', ini));
  assert.match(corpo, /<td class="inv-status-curto">\$\{invStatusCelulaCurta\(r\)\}<\/td>/);
  assert.match(corpo, /<th class="inv-st-th">Status<\/th><th class="num">Germ\.<\/th><th class="num">Vigor<\/th><th class="num">TZ \(%\)<\/th><th class="num">PMS \(g\)<\/th><th class="num">PH<\/th>/);
  assert.match(corpo, /<tr class="inv-det-row" hidden><td colspan="16">\$\{qualDetalhe\(d\)\}<\/td><\/tr>/);
  assert.match(corpo, /<div class="inv-det-box" hidden>\$\{qualDetalhe\(d\)\}<\/div>/);
  assert.ok(!/invAnalisesOutras\(r\)|invStatusCelula\(r\)/.test(corpo), 'sem textos extensos na linha');
  // o mesmo botão abre a linha (tabela) ou a caixa do cartão (celular)
  assert.match(html, /const det = tr \? tr\.nextElementSibling : btn\.parentElement && btn\.parentElement\.querySelector\('\.inv-det-box'\);/);
});

test('RAS, Quadro 1.2 (conferido no PDF oficial do MAPA): massas de pureza e DOSN por espécie, ligadas a cada padrão', () => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('const RAS_QUADRO_1_2 = {', '\nconst RAS_FONTE') + '\nthis.R = RAS_QUADRO_1_2;', ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.R)), {
    AVENA_SATIVA:      { especie: 'Avena sativa L.',      pureza: 120, dosn: 1000 },
    HORDEUM_VULGARE:   { especie: 'Hordeum vulgare L.',   pureza: 120, dosn: 1000 },
    TRITICUM_AESTIVUM: { especie: 'Triticum aestivum L.', pureza: 120, dosn: 1000 },
    PISUM_SATIVUM:     { especie: 'Pisum sativum L.',     pureza: 900, dosn: 1000 },
  });
  for (const [pad, esp] of [['AVEIA_BRANCA_IN45', 'AVENA_SATIVA'], ['CEVADA_IN45', 'HORDEUM_VULGARE'], ['TRIGO_IN45', 'TRITICUM_AESTIVUM'], ['ERVILHA_IN45', 'PISUM_SATIVUM']])
    assert.match(html, new RegExp('const ' + pad + ' = \\{\\n  ras: RAS_QUADRO_1_2\\.' + esp + ','), pad);
  // aveia forrageira: amostra do padrão normativo (600 g nocivas / 60 g cultivadas e silvestres), não a RAS
  assert.match(html, /const AVEIA_FORRAGEIRA_IN44 = \{\n  ras: MASSA_AVEIA_FORRAGEIRA,/);
  assert.match(html, /const MASSA_AVEIA_FORRAGEIRA = \{ fonte: 'IN MAPA 44\/2016 alterada pela IN MAPA 31\/2025, Anexos I e II', especie: 'Avena sativa L\. \(aptidão forrageira\)',\n  pureza: 60, dosn: 600, dosnCultSilv: 60 \};/);
  // a massa da análise não altera os máximos da norma (forrageira continua com 60 g / 600 g)
  assert.match(html, /massaRefG: \{ pureza: 60, cultSilv: 60, nocivas: 600 \},/);
});

// ---- DOSN: complemento da identificação na OBSERVAÇÃO (quantidades mantidas; nada inventado) ----
test('DOSN: "1 semente nociva + 1 outra semente" → Revisão técnica — DOSN — identificar espécies, com o modelo de complemento em "Ver detalhes"', () => {
  const t = carregarTabela(), curto = l => t.invStatusCurto(t.invStatusQualidade(l));
  const ab01 = aveia(95, 85, 99.4, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99.4, 'OUTRAS ESPECIES': 2 }, observacao: '1 semente nociva + 1 outra semente' });
  assert.equal(curto(ab01), 'Revisão técnica — DOSN — identificar espécies');
  const r = f.invConformidadeSementes(ab01);
  assert.ok(!r.itens.some(i => i.sit === 'falha'), 'semente não identificada não é reprovada automaticamente');
  assert.equal(r.itens.find(i => i.det === 'Como complementar').txt,
    'na OBSERVAÇÃO da planilha, mantendo as quantidades: 1 <espécie> (nociva tolerada | nociva proibida) + 1 <espécie> (aveia preta | outra espécie cultivada | semente silvestre | nociva tolerada | nociva proibida)');
  // na célula: selo + "DOSN — identificar espécies"; o resto só em "Ver detalhes"
  assert.match(t.invStatusCelulaCurta(ab01), /<span class="inv-selo rev">Revisão técnica<\/span><span class="inv-st-curto rev"><span class="inv-st-sep"> · <\/span>DOSN — identificar espécies<\/span><\/span>$/);
  assert.match(t.invDetalheLote(ab01), /Como complementar:<\/b> na OBSERVAÇÃO da planilha/);
});

test('DOSN: classe informada entre parênteses completa a identificação (espécie como escrita, sem inventar nomes)', () => {
  const A = (obs, oe, extra = {}) => aveia(95, 85, 99.4, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99.4, 'OUTRAS ESPECIES': oe }, observacao: obs, ...extra });
  // classificadas e dentro dos máximos da S2 forrageira (DOSN em 1.000 g pela RAS cabe na amostra menor) → conforme
  const ok = A('1 Raphanus raphanistrum (nociva tolerada) + 1 azevém (cultivada)', 2);
  assert.equal(st(ok).status, 'Aprovado');
  const pc = f.invConformidadeSementes(ok);
  assert.match(pc.itens.find(i => i.det === 'Identificação (OBSERVAÇÃO)').txt, /^1 × Raphanus raphanistrum \+ 1 × azevém = 2, igual a OUTRAS ESPÉCIES$/);
  assert.equal(pc.itens.find(i => i.det === 'Classe: nociva tolerada').sit, 'ok');
  assert.equal(pc.itens.find(i => i.det === 'Classe: outra espécie cultivada').sit, 'ok');
  // só a classe, sem a espécie: a norma limita por classe → avaliável
  assert.equal(st(A('9 semente nociva tolerada', 9)).status, 'Aprovado');
  assert.equal(st(A('1 semente nociva (tolerada) + 1 outra semente (silvestre)', 2)).status, 'Aprovado');
  assert.equal(st(A('1 outra espécie cultivada + 1 semente silvestre', 2)).status, 'Aprovado');
  // nome sem classe: continua pedindo a classificação
  assert.equal(st(A('1 Raphanus raphanistrum + 1 outra semente', 2)).status, 'Revisão técnica');
  // classe contraditória com a IN 46/2013 (Avena fatua é nociva tolerada): conferir, sem reprovar
  const conf = st(A('3 Avena fatua (cultivada)', 3));
  assert.equal(conf.status, 'Revisão técnica');
  assert.deepEqual(JSON.parse(JSON.stringify(conf.pendencias)), ['conferir lançamentos']);
  // Brassica rapa (variedade não informada) pode ser silvestre: a classe informada estreita
  assert.equal(st(A('1 Brassica rapa (silvestre)', 1)).status, 'Aprovado');
  // a soma da OBSERVAÇÃO continua tendo de bater com OUTRAS ESPÉCIES (quantidades mantidas)
  assert.equal(st(A('1 Raphanus (nociva tolerada) + 2 azevém (cultivada)', 2)).status, 'Revisão técnica');
});

test('DOSN: excesso que independe da identificação é reprovação confirmada; senão Revisão técnica até identificar', () => {
  const C = (obs, oe) => ({ cultura: 'Cevada', cultivar: 'ABI VALENTE', categoria: 'S1', germinacao: null, analises: { 'PUREZA': 99.4, 'OUTRAS ESPECIES': oe }, observacao: obs });
  // cevada S1 (IN 45): máximos somados = 2 + 3 + 3 + 3 + 0 = 11 em 1.000 g (= RAS)
  assert.equal(st(C('5 outra semente', 5)).status, 'Revisão técnica');
  assert.equal(st(C('12 outra semente', 12)).rotulo, 'Reprovado — DOSN');           // passa em qualquer classificação
  assert.equal(st(C('1 semente nociva (proibida)', 1)).rotulo, 'Reprovado — DOSN');  // proibida: máximo 0
  assert.equal(st(C('4 semente nociva', 4)).rotulo, 'Reprovado — DOSN');             // tolerada máx. 3, proibida 0
  assert.equal(st(C('3 semente nociva', 3)).status, 'Revisão técnica');              // cabe como tolerada
});

// ---- Identificação complementar da DOSN (qualidade_identificacoes): edição pela Qualidade ----
function carregarIdent(janela) {
  const ctx = { window: janela }; vm.createContext(ctx);
  vm.runInContext(trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nfunction pesoLoteInverno() { return {}; }\nfunction invFmtKg() { return "—"; }' +
    '\nthis.f = { invIdentGrupos, invIdentValidar, invIdentSituacao, invIdentObservacao, invIdentBloco, invStatusQualidade, invStatusCurto, invDetalheLote, invConformidadeSementes };', ctx);
  return ctx.f;
}
const lote27 = (obs, oe, extra = {}) => ({ lotId: 'INV2626_27AB01', lote: '27AB01', cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', germinacao: null,
  analises: { 'PUREZA': 99.4, 'OUTRAS ESPECIES': oe }, observacao: obs, ...extra });
const comIdent = (l, itens, extra = {}) => { const g = carregarIdent().invIdentGrupos(l);
  Object.defineProperty(l, 'identDosn', { value: { origem: g.origem, itens, versao: 1, atualizadoEm: '2026-12-04T19:00:00Z', atualizadoPor: { nome: 'Qual' }, ...extra }, enumerable: false, configurable: true });
  return l; };
const I = (qtd, especie, classe, grupoOrigem) => ({ qtd, especie, classe, grupoOrigem });

test('identificação: grupos aproveitam as quantidades do laboratório e as classes que cada grupo admite', () => {
  const f = carregarIdent();
  const g = f.invIdentGrupos(lote27('1 semente nociva + 1 outra semente', 2));
  assert.deepEqual(JSON.parse(JSON.stringify(g.origem)), { outrasEspecies: 2, observacao: '1 semente nociva + 1 outra semente' });
  assert.deepEqual(JSON.parse(JSON.stringify(g.grupos.map(x => [x.chave, x.n, x.classes]))), [
    ['semente nociva', 1, ['nocTolerada', 'nocProibida']],
    ['outra semente', 1, ['aveiaPreta', 'outrasEspCult', 'silvestre', 'nocTolerada', 'nocProibida']]]);
  // sem OBSERVAÇÃO: um grupo com o total
  assert.deepEqual(JSON.parse(JSON.stringify(f.invIdentGrupos(lote27('', 4)).grupos.map(x => [x.chave, x.n]))), [['outras espécies', 4]]);
  // não identifica quando não há o que identificar ou o laboratório diverge
  assert.match(f.invIdentGrupos(lote27('', 0)).erro, /nenhuma semente/);
  assert.match(f.invIdentGrupos(lote27('1 semente nociva', 3)).erro, /divergem/);
  assert.match(f.invIdentGrupos({ ...lote27('', 2), analises: { 'PUREZA': 99 } }).erro, /não lançada/);
});

test('identificação: validação por grupo (soma igual à do laboratório, classe admitida, espécie informada, mais de uma espécie por grupo)', () => {
  const f = carregarIdent(), l = lote27('9 semente nociva + 15 outra semente', 24);
  assert.equal(f.invIdentValidar(l, [I(9, 'Raphanus raphanistrum', 'nocTolerada', 'semente nociva'),
    I(10, 'Lolium multiflorum', 'outrasEspCult', 'outra semente'), I(5, 'Bidens pilosa', 'silvestre', 'outra semente')]).ok, true);
  const v = f.invIdentValidar(l, [I(8, 'X', 'silvestre', 'semente nociva'), I(15, '', 'outrasEspCult', 'outra semente')]);
  assert.equal(v.ok, false);
  assert.deepEqual(JSON.parse(JSON.stringify(v.erros)), ['linha 1: classe não admitida para "semente nociva"', 'linha 2: informe a espécie', '"semente nociva": 8 de 9 sementes']);
  assert.match(f.invIdentObservacao([I(1, 'Raphanus (raphanistrum) + x', 'nocTolerada', 'g')]), /^1 Raphanus raphanistrum x \(nociva tolerada\)$/);   // sem parênteses nem "+" no nome
});

test('identificação salva: recalcula o STATUS com a massa e os limites da forrageira; reprovação confirmada aparece sem germinação', () => {
  const f = carregarIdent(), curto = l => f.invStatusCurto(f.invStatusQualidade(l));
  const l0 = lote27('1 semente nociva + 1 outra semente', 2);
  assert.equal(curto(l0), 'Revisão técnica — DOSN — identificar espécies');
  const ok = comIdent(lote27('1 semente nociva + 1 outra semente', 2), [I(1, 'Raphanus raphanistrum', 'nocTolerada', 'semente nociva'), I(1, 'Lolium multiflorum', 'outrasEspCult', 'outra semente')]);
  assert.equal(curto(ok), 'Aguardando germinação');
  const r = f.invConformidadeSementes(ok);
  assert.match(r.itens.find(i => i.det === 'Identificação complementar').txt, /^1 Raphanus raphanistrum \(nociva tolerada\) \+ 1 Lolium multiflorum \(cultivada\) — registrada por Qual em /);
  assert.equal(r.itens.find(i => i.det === 'Observação original').txt, '1 semente nociva + 1 outra semente');   // original preservado
  assert.equal(r.itens.find(i => i.det === 'Massa da amostra (referência)').sit, 'ok');                         // 600 g / 60 g (forrageira)
  const pro = comIdent(lote27('1 semente nociva + 1 outra semente', 2), [I(1, 'Cuscuta sp.', 'nocProibida', 'semente nociva'), I(1, 'Lolium multiflorum', 'outrasEspCult', 'outra semente')]);
  assert.equal(curto(pro), 'Reprovado — DOSN');
  const silv = comIdent(lote27('8 semente nociva + 15 outra semente', 23), [I(8, 'Raphanus raphanistrum', 'nocTolerada', 'semente nociva'),
    I(10, 'Lolium multiflorum', 'outrasEspCult', 'outra semente'), I(5, 'Bidens pilosa', 'silvestre', 'outra semente')]);
  assert.equal(curto(silv), 'Reprovado — DOSN');                                                                 // silvestre S2: máximo 4
});

test('identificação: não aplicada se o laboratório mudar o resultado, se for inválida, e nunca define status à mão', () => {
  const f = carregarIdent(), curto = l => f.invStatusCurto(f.invStatusQualidade(l));
  const itens = [I(1, 'Cuscuta sp.', 'nocProibida', 'semente nociva'), I(1, 'Lolium multiflorum', 'outrasEspCult', 'outra semente')];
  const mud = comIdent(lote27('1 semente nociva + 1 outra semente', 2), itens);
  mud.observacao = '2 semente nociva'; mud.analises['OUTRAS ESPECIES'] = 2;
  assert.equal(f.invStatusQualidade(mud).status, 'Revisão técnica');
  assert.ok(f.invStatusQualidade(mud).pendencias.includes('conferir identificação'));
  assert.equal(f.invIdentSituacao(mud).estado, 'desatualizada');
  // gravada fora da regra (classe não admitida para "semente nociva"): não aplicada, não reprova
  const inv = comIdent(lote27('1 semente nociva + 1 outra semente', 2), [I(1, 'X', 'silvestre', 'semente nociva'), I(1, 'Y', 'nocProibida', 'outra semente')]);
  assert.equal(f.invIdentSituacao(inv).estado, 'invalida');
  assert.equal(f.invStatusQualidade(inv).status, 'Revisão técnica');
  // um campo "status" no documento é ignorado: o status vem só dos resultados
  const forjado = comIdent(lote27('1 semente nociva + 1 outra semente', 2), [I(1, 'Raphanus raphanistrum', 'nocTolerada', 'semente nociva'), I(1, 'Lolium multiflorum', 'outrasEspCult', 'outra semente')], { status: 'Reprovado' });
  assert.equal(curto(forjado), 'Aguardando germinação');
});

test('identificação: botão em "Ver detalhes" só para quem pode editar; tabela continua curta', () => {
  const l = lote27('1 semente nociva + 1 outra semente', 2);
  assert.equal(carregarIdent(undefined).invIdentBloco(l).includes('inv-ident-btn'), false);
  assert.equal(carregarIdent({ SM_IDENT: { disponivel: true, podeEditar: false } }).invIdentBloco(l).includes('inv-ident-btn'), false);
  const pode = carregarIdent({ SM_IDENT: { disponivel: true, podeEditar: true } });
  assert.match(pode.invIdentBloco(l), /<h5>Identificação da DOSN<\/h5><p>Espécies ainda não identificadas pela Qualidade\.<\/p><button type="button" class="inv-det-btn inv-ident-btn" onclick="invIdentAbrir\('INV2626_27AB01'\)">Identificar espécies<\/button>/);
  assert.match(pode.invDetalheLote(l), /Identificação da DOSN/);
  assert.match(carregarIdent({ SM_IDENT: { disponivel: false, podeEditar: false } }).invIdentBloco(l), /Edição indisponível/);
  // lote sem DOSN a identificar: sem bloco
  assert.equal(pode.invIdentBloco(lote27('', 0)), '');
  // na tabela: só o status curto (nenhum texto da identificação na célula)
  const ini = html.indexOf('function renderInvernoLotesTable'), corpo = html.slice(ini, html.indexOf('// -------- CULTIVARES --------', ini));
  assert.ok(!/invIdent/.test(corpo));
});

test('identificação: leitura após o login, gravação por transação com histórico e versão, só ADMIN e QUALIDADE, sem status', () => {
  assert.match(html, /const PERFIS_EDITAM_IDENT = \['ADMIN', 'QUALIDADE'\];/);
  assert.match(html, /await smDb\.collection\('qualidade_identificacoes'\)\.get\(\)/);
  const ini = html.indexOf('async function smSalvarIdentificacao'), corpo = html.slice(ini, html.indexOf('\n  }\n', ini));
  assert.match(corpo, /smDb\.runTransaction/);
  assert.match(corpo, /tx\.set\(ref, salvo\);\s*tx\.set\(ref\.collection\('historico'\)\.doc\(\), salvo\);/);
  assert.match(corpo, /versao: versaoAtual \+ 1/);
  assert.match(corpo, /FieldValue\.serverTimestamp\(\)/);
  assert.ok(!/status/i.test(corpo.replace(/\/\/.*$/gm, '')), 'nenhum campo de status gravado');
  // a coleção qualidade/ (resultados do laboratório) não é gravada pela tela
  assert.ok(!/collection\('qualidade'\)\.(doc\([^)]*\)\.)?(set|update|add)\(/.test(html));
});

// ---- Matriz normativa 13/12/2026: aveia preta, azevém, ervilhaca, nabo, triticale, centeio, canola ----
test('matriz normativa: novas culturas com padrão próprio por categoria (valores conferidos nas fontes oficiais)', () => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nthis.p = { AVEIA_PRETA_IN44, AZEVEM_IN44, ERVILHACA_IN44, NABO_IN44, TRITICALE_IN45, CENTEIO_IN45, CANOLA_IN45, AVEIA_FORRAGEIRA_IN44, PADROES_SEMENTES };', ctx);
  const P = JSON.parse(JSON.stringify(ctx.p));
  const col = (pad, k) => ['BÁSICA', 'C1', 'C2', 'S1', 'S2'].map(c => pad.categorias[c][k]);
  assert.deepEqual(col(P.AVEIA_PRETA_IN44, 'germ'), [70, 80, 80, 80, 80]);
  assert.deepEqual(col(P.AVEIA_PRETA_IN44, 'pureza'), [98, 98, 98, 97, 96]);
  assert.deepEqual(col(P.AVEIA_PRETA_IN44, 'outrasEspCult'), [0, 1, 1, 2, 10]);
  assert.deepEqual(col(P.AZEVEM_IN44, 'germ'), [60, 70, 70, 70, 70]);
  assert.deepEqual(col(P.AZEVEM_IN44, 'nocTolerada'), [0, 5, 5, 10, 15]);
  assert.deepEqual(col(P.TRITICALE_IN45, 'germ'), [70, 80, 80, 80, 80]);
  assert.deepEqual(col(P.TRITICALE_IN45, 'aveia'), [0, 0, 1, 1, 1]);
  assert.deepEqual(col(P.CENTEIO_IN45, 'silvestre'), [0, 1, 2, 3, 3]);
  assert.deepEqual(col(P.CANOLA_IN45, 'outrasEspCult'), [0, 1, 1, 2, 2]);
  assert.deepEqual(col(P.CANOLA_IN45, 'nocTolerada'), [0, 0, 1, 2, 2]);
  // aveia branca forrageira: germinação conferida (Básica 70, demais 80)
  assert.deepEqual(col(P.AVEIA_FORRAGEIRA_IN44, 'germ'), [70, 80, 80, 80, 80]);
  // ervilhaca: IN 31/2025 Anexos III/IV confirmados no DOU (30/10/2025)
  assert.deepEqual(col(P.ERVILHACA_IN44, 'germ'), [70, 70, 70, 70, 70]);
  assert.deepEqual(col(P.ERVILHACA_IN44, 'outrasEspCult'), [1, 3, 3, 6, 12]);
  assert.deepEqual(col(P.ERVILHACA_IN44, 'nocTolerada'), [2, 4, 4, 8, 16]);
  assert.deepEqual(P.ERVILHACA_IN44.massaRefG, { pureza: 140, cultSilv: 140, nocivas: 1000 });
  // nabo: IN 31/2025 Anexos V/VI confirmados no DOU; massas novas 30/30/150 g
  assert.deepEqual(col(P.NABO_IN44, 'germ'), [60, 65, 65, 65, 65]);
  assert.deepEqual(col(P.NABO_IN44, 'pureza'), [97, 97, 97, 97, 95]);
  assert.deepEqual(col(P.NABO_IN44, 'nocTolerada'), [3, 10, 10, 20, 30]);
  assert.deepEqual(P.NABO_IN44.massaRefG, { pureza: 30, cultSilv: 30, nocivas: 150 });
  for (const k of ['AVEIA PRETA', 'AZEVEM', 'ERVILHACA', 'NABO', 'TRITICALE', 'CENTEIO', 'CANOLA'])
    assert.ok(P.PADROES_SEMENTES[k], k + ' cadastrada');
});

test('matriz normativa: conforme, reprovado (germinação/pureza/DOSN) e pendente nas novas culturas', () => {
  // massa lançada = referência da norma (DOSN) para concluir a contagem
  const okA = { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 500 };
  assert.equal(st(cult('Aveia Preta', 'S1', 95, okA)).status, 'Aprovado');
  assert.equal(st(cult('Aveia Preta', 'S1', 95, { ...okA, 'PUREZA': 96.9 })).status, 'Reprovado');       // pureza S1: 97%
  assert.equal(st(cult('Aveia Preta', 'C1', 75, okA)).status, 'Reprovado');                               // germinação C1: 80% (faixa interna também reprova)
  const dosn = st(cult('Aveia Preta', 'S2', 95, { ...okA, 'OUTRAS ESPECIES': 13 }, '13 Avena fatua'));     // nociva tolerada S2: 12 em 500 g
  assert.equal(dosn.status, 'Reprovado');
  assert.match(dosn.motivo, /^DOSN: 13 Avena fatua \(aveia selvagem\) — nociva tolerada · limite S2: 12 em 500 g/);
  // outra aveia cultivada conta como outra espécie; a própria aveia preta, não
  assert.equal(st(cult('Aveia Preta', 'S1', 95, { ...okA, 'OUTRAS ESPECIES': 3 }, '3 aveia branca')).status, 'Reprovado');   // cultivada S1: 2
  assert.equal(st(cult('Aveia Preta', 'S1', 95, { ...okA, 'OUTRAS ESPECIES': 1 }, '1 aveia preta')).status, 'Revisão técnica');
  // azevém: germinação da norma 70% (C1–S2); abaixo dela reprova mesmo na faixa interna condicional
  const okZ = { 'PUREZA': 98, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 60 };
  assert.equal(st(cult('Azevém', 'S1', 95, okZ)).status, 'Aprovado');
  assert.equal(st(cult('Azevém', 'S1', 85, okZ)).status, 'Condicional');
  assert.equal(st(cult('Triticale', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 1000 })).status, 'Aprovado');
  assert.equal(st(cult('Centeio', 'C2', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 1000 })).status, 'Aprovado');
  assert.equal(st(cult('Canola', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 100 })).status, 'Aprovado');
  assert.equal(st(cult('Canola', 'S1', 95, { 'PUREZA': 97.9, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 100 })).status, 'Reprovado');
  // pendente: sem análises, nunca aprovado
  assert.equal(st({ cultura: 'Aveia Preta', categoria: 'S1', germinacao: null, analises: {} }).status, 'Aguardando resultados');
  assert.equal(st({ cultura: 'Canola', categoria: 'S1', germinacao: 95, vigor: 90, analises: {} }).status, 'Aguardando resultados');
});

test('matriz normativa: ervilhaca e nabo confirmados no DOU avaliam; sem MASSA lançada a DOSN não conclui', () => {
  // sem MASSA (g) lançada, a DOSN não conclui (ras do laboratório não confirmado)
  const erv = st(cult('Ervilhaca', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0 }));
  assert.equal(erv.status, 'Revisão técnica');
  assert.match(erv.motivo, /DOSN:/);
  // com a massa de referência das nocivas lançada, conclui pelos limites da IN 31/2025
  assert.equal(st(cult('Ervilhaca', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 1000 })).status, 'Aprovado');
  assert.equal(st(cult('Ervilhaca', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 9, 'MASSA (g)': 1000 }, '9 Avena fatua')).status, 'Reprovado'); // tolerada S1: 8
  assert.equal(st(cult('Ervilhaca', 'S2', 95, { 'PUREZA': 94, 'OUTRAS ESPECIES': 0 })).status, 'Reprovado');
  const nabo = st(cult('Nabo', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0 }));
  assert.equal(nabo.status, 'Revisão técnica');
  assert.equal(st(cult('Nabo', 'S1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 150 })).status, 'Aprovado');
  assert.equal(st(cult('Nabo', 'C1', 64, { 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 150 })).status, 'Reprovado'); // germinação C1: 65%
  // azevém: exceção do tetrazólio aparece como informação no parecer
  const az = f.invConformidadeSementes(cult('Azevém', 'S1', 95, { 'PUREZA': 98, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 60 }));
  assert.match(az.itens.find(i => i.det === 'Exceção prevista').txt, /tetrazólio/);
});

// ---- Trigo mourisco: Anexo XXX residual da IN 45/2013 (pesquisa oficial 13/12/2026) ----
test('trigo mourisco: valores do Anexo XXX por categoria, massas RAS Quadro 1.5', () => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nthis.p = { TRIGO_MOURISCO_IN45, PADROES_SEMENTES };', ctx);
  const P = JSON.parse(JSON.stringify(ctx.p));
  const col = k => ['BÁSICA', 'C1', 'C2', 'S1', 'S2'].map(c => P.TRIGO_MOURISCO_IN45.categorias[c][k]);
  assert.deepEqual(col('germ'), [60, 60, 60, 60, 60]);
  assert.deepEqual(col('pureza'), [97, 97, 97, 97, 97]);
  assert.deepEqual(col('outrasSementesPct'), [0, 0.1, 0.1, 0.1, 0.2]);
  assert.deepEqual(col('outrasEspCult'), [0, 3, 5, 6, 10]);
  assert.deepEqual(col('silvestre'), [0, 3, 5, 7, 10]);
  assert.deepEqual(col('nocTolerada'), [0, 2, 4, 5, 6]);
  // nociva proibida 0 em todas (o DOU imprime "4" na S1: divergência sinalizada, não aplicada)
  assert.deepEqual(col('nocProibida'), [0, 0, 0, 0, 0]);
  assert.deepEqual(P.TRIGO_MOURISCO_IN45.massaRefG, { pureza: 60, cultSilv: 600, nocivas: 600 });
  assert.ok(P.PADROES_SEMENTES['TRIGO MOURISCO'], 'TRIGO MOURISCO cadastrada');
});

test('trigo mourisco: germinação/pureza avaliam; DOSN conclui com MASSA de 600 g lançada', () => {
  const okM = { 'PUREZA': 98, 'OUTRAS ESPECIES': 0 };
  // conforme nos parâmetros conferidos, mas a DOSN não conclui sem MASSA lançada
  const conf = f.invConformidadeSementes(cult('Trigo Mourisco', 'S1', 95, okM));
  assert.equal(conf.itens.find(i => i.det === 'Pureza').sit, 'ok');
  assert.equal(conf.itens.find(i => i.det === 'Germinação').sit, 'ok');
  assert.match(conf.itens.find(i => i.det === 'Exceção prevista').txt, /Anexo XXX/);
  assert.equal(st(cult('Trigo Mourisco', 'S1', 95, okM)).status, 'Revisão técnica');
  assert.equal(st(cult('Trigo Mourisco', 'S1', 95, { ...okM, 'MASSA (g)': 600 })).status, 'Aprovado');
  // pureza abaixo de 97% reprova; germinação abaixo do padrão legal (60%) reprova
  assert.equal(st(cult('Trigo Mourisco', 'S1', 95, { ...okM, 'PUREZA': 96.9 })).status, 'Reprovado');
  assert.equal(st(cult('Trigo Mourisco', 'C1', 59, okM)).status, 'Reprovado');
  // pendente: sem análises, nunca aprovado
  assert.equal(st({ cultura: 'Trigo Mourisco', categoria: 'S1', germinacao: null, analises: {} }).status, 'Aguardando resultados');
  // trigo mourisco não é trigo: no lote de mourisco, trigo é outra espécie; mourisco é a própria espécie
  assert.equal(st(cult('Trigo Mourisco', 'S1', 95, { ...okM, 'OUTRAS ESPECIES': 1 }, '1 trigo mourisco')).status, 'Revisão técnica');
  // e no lote de trigo, trigo mourisco conta como outra espécie cultivada (C1: máximo 0)
  assert.equal(st(cult('Trigo', 'C1', 95, { 'PUREZA': 99, 'OUTRAS ESPECIES': 1, 'MASSA (g)': 1000 }, '1 trigo mourisco')).status, 'Reprovado');
});
