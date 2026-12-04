// Status de qualidade do Inverno (invStatusQualidade): germinação, vigor e pureza juntos, sem o antigo
// "Status interno" (só germinação ≥ 90%). Sem navegador. Rodar: node --test tests/tela-status-qualidade-inverno.test.mjs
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

test('germinação: ≥ 90% atende, 80 a 89,9% condicional, < 80% reprova', () => {
  assert.equal(st(aveia(90, 85, 99)).status, 'Aprovado');
  assert.equal(st(aveia(89.9, 85, 99)).status, 'Condicional');
  assert.equal(st(aveia(80, 85, 99)).status, 'Condicional');
  assert.equal(st(aveia(79.9, 85, 99)).status, 'Reprovado');
  assert.match(st(aveia(85, 85, 99)).motivo, /Germinação 85% \(80 a 89,9%: condicional\)/);
});

test('vigor: ≥ 80% atende, < 80% reprova mesmo com germinação alta', () => {
  assert.equal(st(aveia(98, 80, 99)).status, 'Aprovado');
  const r = st(aveia(98, 79.9, 99));
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /Vigor 79,9% \(abaixo de 80%\)/);
  assert.ok(!/Germinação/.test(r.motivo), 'o motivo mostra o que reprovou');
});

test('pureza: mínimo do padrão da cultura, aptidão e categoria; abaixo reprova', () => {
  assert.equal(st(aveia(95, 85, 96)).status, 'Aprovado');                       // S2 forrageira: 96%
  const r = st(aveia(95, 85, 95.9));
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /Pureza 95,9% · mínimo 96,0%/);
  assert.equal(st(aveia(95, 85, 97.9, { categoria: 'C1' })).status, 'Reprovado');   // C1: 98%
  assert.equal(st(aveia(95, 85, 98, { categoria: 'C1' })).status, 'Aprovado');
});

test('pureza sem padrão cadastrado: Revisão técnica (nenhum limite único inventado)', () => {
  const cev = { cultura: 'Cevada', cultivar: 'ABI VALENTE', categoria: 'S1', germinacao: 95, vigor: 90, analises: { 'PUREZA': 99.9 } };
  const r = st(cev);
  assert.equal(r.status, 'Revisão técnica');
  assert.match(r.motivo, /sem padrão de pureza cadastrado para Cevada/);
  // cultivar fora do RNC conferido: o mínimo depende da aptidão → também não aprova
  assert.equal(st(aveia(95, 85, 99, { cultivar: 'URS CORONA' })).status, 'Revisão técnica');
  // categoria sem padrão
  assert.equal(st(aveia(95, 85, 99, { categoria: 'XYZ' })).status, 'Revisão técnica');
});

test('falta resultado: Aguardando resultados, nunca aprovado', () => {
  const r = st(aveia(95, 85, null));
  assert.equal(r.status, 'Aguardando resultados');
  assert.equal(r.motivo, 'falta lançar: pureza');
  // vigor é critério interno: sem resultado, o lote é classificado por germinação e pureza
  assert.equal(st(aveia(95, null, 99)).status, 'Aprovado');
  assert.equal(st(aveia(95, null, 99)).motivo, 'Germinação 95% (mínimo 90%); Pureza 99% · mínimo 96,0% · Vigor não analisado');
  assert.equal(st(aveia(85, null, 99)).status, 'Condicional');
  assert.equal(st(aveia(70, null, 99)).status, 'Reprovado');
  assert.equal(st(aveia(95, null, null)).motivo, 'falta lançar: pureza · Vigor não analisado');
  assert.equal(st({ cultura: 'Aveia Branca', cultivar: 'IPR ESMERALDA', categoria: 'S1', germinacao: null, analises: {} }).motivo,
    'falta lançar: germinação, pureza · Vigor não analisado');
  assert.equal(st({ cultura: 'Ervilha', germinacao: 97, vigor: 95, analises: {} }).status, 'Aguardando resultados');
  // o que já está em revisão também aparece no motivo (27AB01–09: "semente nociva" sem espécie)
  const ab = aveia(null, null, 99.4, { analises: { 'PUREZA': 99.4, 'OUTRAS ESPECIES': 2 }, observacao: '1 semente nociva + 1 outra semente' });
  assert.equal(st(ab).status, 'Aguardando resultados');
  assert.equal(st(ab).motivo, 'falta lançar: germinação · em revisão técnica: parecer normativo · Vigor não analisado');
});

test('falha comprovada aparece mesmo faltando outros resultados', () => {
  const r = st(aveia(70, null, null));
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /Germinação 70% \(abaixo de 80%\)/);
});

test('um resultado bom não esconde outro ruim (vários motivos juntos)', () => {
  const r = st(aveia(99, 70, 90));
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /Vigor 70%.*; Pureza 90%/);
});

test('parecer normativo Não conforme reprova só com a massa confirmada; Revisão técnica do parecer leva à Revisão técnica', () => {
  // PGW IMPACTA S2: 126 Avena fatua (nociva tolerada, máximo 12 em 600 g)
  const pgw = { cultura: 'AVEIA BRANCA', cultivar: 'IMPACTA', categoria: 'S2', germinacao: 95, vigor: 90,
    analises: { 'PUREZA': 99.8, 'OUTRAS ESPECIES': 162 }, observacao: '30 Brassica rapa + 126 Avena fatua + 6 trigos' };
  // como está hoje (sem MASSA (g)): massa analisada não confirmada → Revisão técnica, sem presumir reprovação
  const sem = st(pgw);
  assert.equal(sem.status, 'Revisão técnica');
  assert.match(sem.motivo, /massa da análise não confirmada/);
  // 1.000 g lançada (massa da IN 45, não a da forrageira): sem conclusão → Revisão técnica
  assert.equal(st({ ...pgw, analises: { ...pgw.analises, 'MASSA (g)': 1000 } }).status, 'Revisão técnica');
  // 600 g confirmada (referência da IN 44/31 para nocivas) → excesso comprovado
  const r = st({ ...pgw, analises: { ...pgw.analises, 'MASSA (g)': 600 } });
  assert.equal(r.status, 'Reprovado');
  assert.match(r.motivo, /Parecer normativo nociva tolerada: 126 sementes/);
  // 27AB04: "9 semente nociva" sem espécie → identificação insuficiente
  const ab04 = aveia(95, 85, 99.5, { analises: { 'OFICIAL VIGOR': 85, 'PUREZA': 99.5, 'OUTRAS ESPECIES': 9, 'MASSA (g)': 600 }, observacao: '9 semente nociva' });
  const r2 = st(ab04);
  assert.equal(r2.status, 'Revisão técnica');
  assert.match(r2.motivo, /identificação insuficiente/);
});

test('germinação do padrão da norma não bloqueia: só a regra 90/80% do status vale para germinação', () => {
  // IN 44 (forrageira): mínimo de germinação não conferido no texto oficial → sem efeito no status
  assert.equal(st(aveia(92, 85, 99)).status, 'Aprovado');
});

test('vigor: campo do robô (PGW), coluna oficial preferida, valores ambíguos ou inválidos em revisão', () => {
  assert.equal(st(aveia(95, null, 99, { vigor: 85 })).status, 'Aprovado');
  const ambos = aveia(95, null, 99, { analises: { 'VIGOR UCS %': 70, 'OFICIAL VIGOR': 85, 'PUREZA': 99, 'OUTRAS ESPECIES': 0, 'MASSA (g)': 600 } });
  assert.equal(st(ambos).status, 'Aprovado');                                    // oficial (85) prevalece sobre UCS (70)
  assert.equal(st(aveia(95, 0.85, 99)).status, 'Revisão técnica');               // fração ou percentual?
  assert.equal(st(aveia(95, 0.85, 99, { analises_pct: ['OFICIAL VIGOR'] })).status, 'Aprovado');   // célula em % na planilha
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
  assert.equal(f.invStatusTxt(aveia(95, 85, 99)), 'Aprovado');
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

test('DOSN sem massa confirmada: nem aprova nem reprova (Revisão técnica), mesmo com contagem zero', () => {
  const r = st(semMassa(aveia(95, 85, 99)));                     // OUTRAS ESPÉCIES = 0
  assert.equal(r.status, 'Revisão técnica');
  assert.match(r.motivo, /massa da análise não confirmada/);
  // 27AB10: 80 sementes acima da soma de todos os máximos — sem massa confirmada, não reprova
  const ab10 = semMassa(aveia(95, 85, 99.9, { analises: { 'PUREZA': 99.9, 'OUTRAS ESPECIES': 80 }, observacao: '38 semente nociva + 42 outra semente' }));
  assert.equal(st(ab10).status, 'Revisão técnica');
  // sem nenhuma contagem da DOSN, a massa não pesa
  const semDosn = { cultura: 'Aveia Branca', cultivar: 'PGA0155', categoria: 'S2', germinacao: 95, analises: { 'PUREZA': 99 } };
  assert.equal(st(semDosn).status, 'Aprovado');
  // pureza (%) abaixo do mínimo reprova pelo próprio percentual
  assert.equal(st(semMassa(aveia(95, 85, 90))).status, 'Reprovado');
});
