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
    '\nthis.f = { invStatusQualidade, invStatusTxt, invSelo, invStatusCelula, INV_STATUS_OPCOES };', ctx);
  return ctx.f;
}
const f = carregar();
const st = l => f.invStatusQualidade(l);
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
  assert.match(dosn.motivo, /^DOSN: nociva tolerada — 126 sementes identificadas na OBSERVAÇÃO · máximo 12 em 600 g/);
  const varios = st(aveia(100, 70, 90));
  assert.equal(varios.status, 'Reprovado');
  assert.match(varios.motivo, /^Vigor: 70% \(abaixo de 80%\); Pureza: 90% · mínimo 96,0%/);   // todos os responsáveis
});

test('reprovação confirmada aparece na hora, mesmo com outros resultados pendentes', () => {
  const r = st({ ...pgwBase, germinacao: null, vigor: null, analises: { ...pgwBase.analises, 'MASSA (g)': 600 } });
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /^DOSN: nociva tolerada/);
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

test('sem padrão cadastrado (cultura, aptidão ou categoria): Revisão técnica, sem presumir limites', () => {
  const cev = st({ cultura: 'Cevada', cultivar: 'ABI VALENTE', categoria: 'S1', germinacao: 95, vigor: 90, analises: { 'PUREZA': 99.9, 'OUTRAS ESPECIES': 0 } });
  assert.equal(cev.status, 'Revisão técnica');
  assert.match(cev.motivo, /Pureza: 99,9%: sem padrão de pureza cadastrado para Cevada; DOSN: 0 sementes: sem padrão de DOSN cadastrado para Cevada/);
  assert.equal(st(aveia(95, 85, 99, { cultivar: 'URS CORONA' })).status, 'Revisão técnica');   // aptidão não conferida
  assert.equal(st(aveia(95, 85, 99, { categoria: 'XYZ' })).status, 'Revisão técnica');          // categoria sem padrão
});

test('falta resultado obrigatório: Aguardando resultados, nunca aprovado', () => {
  assert.equal(st(aveia(95, 85, null)).motivo, 'falta lançar: pureza · OC não analisada');
  const nada = st({ cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1', germinacao: null, analises: {} });
  assert.equal(nada.status, 'Aguardando resultados');
  assert.equal(nada.motivo, 'falta lançar: germinação, pureza, DOSN · Vigor não analisado · OC não analisada');
  assert.equal(st({ cultura: 'Ervilha', germinacao: 97, vigor: 95, analises: {} }).status, 'Aguardando resultados');
  // o que já está em revisão também aparece (27AB01–09: "semente nociva" sem espécie, sem massa confirmada)
  const ab = semMassa(aveia(null, null, 99.4, { analises: { 'PUREZA': 99.4, 'OUTRAS ESPECIES': 2 }, observacao: '1 semente nociva + 1 outra semente' }));
  assert.equal(st(ab).motivo, 'falta lançar: germinação · em revisão técnica: DOSN · Vigor não analisado · OC não analisada');
});

test('DOSN sem massa confirmada: nem aprova nem reprova (Revisão técnica), mesmo com contagem zero', () => {
  const r = st(semMassa(aveia(95, 85, 99)));
  assert.equal(r.status, 'Revisão técnica');
  assert.match(r.motivo, /^DOSN: Massa da amostra \(referência\) — massa da análise não confirmada/);
  const pgw = st(pgwBase);                                                         // PGW como está hoje
  assert.equal(pgw.status, 'Revisão técnica');
  assert.equal(st({ ...pgwBase, analises: { ...pgwBase.analises, 'MASSA (g)': 1000 } }).status, 'Revisão técnica');   // 1.000 g: sem conclusão
  const ab10 = semMassa(aveia(95, 85, 99.9, { analises: { 'PUREZA': 99.9, 'OUTRAS ESPECIES': 80 }, observacao: '38 semente nociva + 42 outra semente' }));
  assert.equal(st(ab10).status, 'Revisão técnica');
  // pureza (%) abaixo do mínimo reprova pelo próprio percentual, com ou sem a massa da DOSN
  const pu = st(semMassa(aveia(95, 85, 90)));
  assert.equal(pu.status, 'Reprovado');
  assert.match(pu.motivo, /^Pureza: 90%/);
});

test('identificação insuficiente na DOSN (27AB04) → Revisão técnica', () => {
  const r = st(aveia(95, 85, 99.5, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99.5, 'OUTRAS ESPECIES': 9, 'MASSA (g)': 600 }, observacao: '9 semente nociva' }));
  assert.equal(r.status, 'Revisão técnica');
  assert.match(r.motivo, /^DOSN: identificação insuficiente/);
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
  assert.match(html, /<td class="inv-status-cel">\$\{invStatusCelula\(l\)\}<\/td>/);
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
