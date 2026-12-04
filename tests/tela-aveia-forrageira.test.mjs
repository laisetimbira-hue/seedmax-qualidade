// Aveia branca FORRAGEIRA: padrão da IN MAPA 44/2016 alterada pela IN MAPA 31/2025 (sem navegador).
// Regra: só número conferido no texto oficial é aplicado; sem ele → Revisão técnica com o motivo.
// Rodar: node --test tests/tela-aveia-forrageira.test.mjs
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
// contexto novo a cada carga: os valores de teste nunca vazam para outro teste
function carregar(valores) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
    trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
    '\nthis.f = { invConformidadeSementes, invConformidadeHtml, AVEIA_FORRAGEIRA_IN44, invAnalisesOutras };', ctx);
  if (valores) {
    const p = ctx.f.AVEIA_FORRAGEIRA_IN44;
    p.fonteConferida = 'VALORES FICTÍCIOS DE TESTE';
    p.massaRefG.cultSilv = valores.massa[0]; p.massaRefG.nocivas = valores.massa[1];
    Object.assign(p.categorias.S2, valores.S2);
  }
  return ctx.f;
}
const item = (r, det) => r.itens.filter(i => i.det === det);
// lotes da PGW como na planilha atualizada (Impacta S2, massa 1.000 g, soma da OBSERVAÇÃO = OUTRAS ESPECIES)
const PGW = [
  ['PGWS226002', 99.8, 162, '30 Brassica rapa + 126 Avena fatua + 6 trigos'],
  ['PGWS226002A', 99.4, 70, '1 Brassica rapa + 68 Avena fatua + 1 trigo'],
  ['PGWS226002B', 99.5, 121, '32 Brassica rapa + 88 Avena fatua + 1 trigo'],
  ['PGWS226002C', 99.2, 120, '7 Brassica rapa + 113 Avena fatua '],
  ['PGWS226002D', 98.8, 238, '111 Brassica rapa + 127 Avena fatua REPASSE'],
];
const lote = ([lote, pureza, oe, obs], extra = {}) => ({ lote, empresa: 'PGW', cultura: 'AVEIA BRANCA', cultivar: 'IMPACTA', categoria: 'S2',
  germinacao: null, status: null, observacao: obs, analises: { 'PUREZA': pureza, 'OUTRAS ESPECIES': oe }, ...extra });   // sem MASSA (g), como hoje
// MASSA (g) lançada: massa da análise confirmada (igual à referência → contagens concluem)
const comMassa = (l, g) => ({ ...l, analises: { ...l.analises, 'MASSA (g)': g } });
// valores FICTÍCIOS só para exercitar a regra (não são os da norma)
const FICT = { massa: [100, 500], S2: { pureza: 97, germ: 80, aveiaPreta: 4, outrasEspCult: 5, silvestre: 4, nocTolerada: 10, nocProibida: 0 } };

test('valores transcritos do DOU (IN 31/2025, Anexos I e II, Avena sativa L.); germinação não conferida', () => {
  const p = carregar().AVEIA_FORRAGEIRA_IN44;
  assert.match(p.fonteConferida, /DOU de 30\/10\/2025, Edição 207, Seção 1, p\. 5/);
  assert.deepEqual(JSON.parse(JSON.stringify(p.massaRefG)), { pureza: 60, cultSilv: 60, nocivas: 600 });
  const c = JSON.parse(JSON.stringify(p.categorias));
  const col = k => ['BÁSICA', 'C1', 'C2', 'S1', 'S2'].map(cat => c[cat][k]);
  assert.deepEqual(col('pureza'), [98, 98, 98, 97, 96]);
  assert.deepEqual(col('outrasEspCult'), [0, 1, 1, 2, 10]);
  assert.deepEqual(col('aveiaPreta'), [0, 2, 2, 5, 10]);            // (Outras espécies de aveia)
  assert.deepEqual(col('silvestre'), [0, 1, 1, 2, 4]);
  assert.deepEqual(col('nocTolerada'), [1, 3, 3, 6, 12]);
  assert.deepEqual(col('nocProibida'), [0, 0, 0, 0, 0]);
  assert.deepEqual(col('germ'), [null, null, null, null, null]);   // coluna cortada na cópia conferida
});

test('lotes PGW (Impacta S2) sem MASSA (g): DOSN em 1.000 g pela RAS, máximos da IN 44/31 em 600 g → excesso sem conclusão (Revisão técnica)', () => {
  const f = carregar();
  for (const d of PGW) {
    const r = f.invConformidadeSementes(lote(d));
    assert.equal(r.resultado, 'Revisão técnica', d[0]);
    assert.ok(!r.itens.some(i => i.sit === 'falha'), d[0]);          // contagem de 1.000 g não é convertida para 600 g
    const tol = item(r, 'Classe: nociva tolerada')[0];
    assert.equal(tol.sit, 'revisao');
    assert.match(tol.txt, /máximo 12 em 600 g \(DOSN em 1\.000 g pela RAS, maior que a amostra da norma: excesso não confirmado, sem converter a contagem\)$/);
    assert.equal(tol.falta, 'decisão sobre o máximo da norma em 600 g com DOSN em 1.000 g (RAS)');
    assert.equal(item(r, 'Pureza')[0].sit, 'ok');                   // ≥ 96,0%: o percentual não depende da massa
    const m = item(r, 'Massa da amostra (referência)')[0];
    assert.equal(m.sit, 'info');
    assert.match(m.txt, /^massa analisada = RAS \(MAPA, 2009\), Quadro 1\.2, Avena sativa L\.: pureza 120 g; DOSN 1\.000 g\. A norma fixa os máximos da DOSN 600 g para nocivas e 60 g para cultivadas e silvestres/);
  }
  // dentro do máximo, a amostra maior da RAS confirma a conformidade (cabe na amostra menor da norma)
  const ok = f.invConformidadeSementes(lote(['X', 99, 3, '3 Avena fatua']));
  assert.equal(item(ok, 'Classe: nociva tolerada')[0].sit, 'ok');
  // 1.000 g (massa da IN 45, de grão) também não conclui para a forrageira
  assert.equal(f.invConformidadeSementes(comMassa(lote(PGW[0]), 1000)).resultado, 'Revisão técnica');
});

test('lotes PGW (Impacta S2) com massa confirmada de 600 g: Avena fatua acima de 12 em 600 g → Não conforme', () => {
  const f = carregar();
  for (const d of PGW) {
    const r = f.invConformidadeSementes(comMassa(lote(d), 600));
    assert.equal(r.resultado, 'Não conforme', d[0]);
    const tol = item(r, 'Classe: nociva tolerada')[0];
    assert.equal(tol.sit, 'falha');
    assert.match(tol.txt, /máximo 12 em 600 g$/);
  }
  const r0 = f.invConformidadeSementes(comMassa(lote(PGW[0]), 600));
  assert.match(item(r0, 'Classe: outra espécie cultivada')[0].txt, /^6 sementes .* máximo 10/);   // trigo dentro
  assert.equal(item(r0, 'Classe: outra espécie cultivada')[0].sit, 'ok');
  // germinação lançada: mínimo não conferido → item em revisão (não reprova nem aprova)
  const g = f.invConformidadeSementes(lote(['X', 99, 0, null], { germinacao: 92, status: 'Aprovado' }));
  assert.equal(g.resultado, 'Revisão técnica');
  assert.match(item(g, 'Germinação')[0].txt, /limite oficial não conferido/);
});

test('com limites conferidos: excesso de nociva tolerada reprova; massa de referência por classe', () => {
  const f = carregar(FICT);
  const r = f.invConformidadeSementes(comMassa(lote(PGW[1]), 500));  // 68 A. fatua, 1 trigo, 1 B. rapa
  assert.equal(r.resultado, 'Não conforme');
  assert.match(item(r, 'Classe: nociva tolerada')[0].txt, /^68 sementes identificadas na OBSERVAÇÃO · máximo 10 em 500 g/);
  assert.equal(item(r, 'Classe: nociva tolerada')[0].sit, 'falha');
  assert.equal(item(r, 'Classe: outra espécie cultivada')[0].sit, 'ok');   // 1 trigo ≤ 5
  assert.match(item(r, 'Massa da amostra (referência)')[0].txt, /^500 g lançada = referência \(DOSN 500 g para nocivas e 100 g para cultivadas e silvestres\)/);
  assert.match(r.norma, /VALORES FICTÍCIOS DE TESTE/);
});

test('com limites conferidos e tudo dentro: Conforme; massa lançada abaixo da referência: Revisão técnica', () => {
  const f = carregar(FICT);
  const ok = comMassa(lote(['X', 99.0, 3, '2 Avena fatua + 1 trigo'], { germinacao: 90, status: 'Aprovado' }), 500);
  assert.equal(f.invConformidadeSementes(ok).resultado, 'Conforme');
  const pouca = comMassa(ok, 400);                                            // < 500 g de referência para nocivas
  const r = f.invConformidadeSementes(pouca);
  assert.equal(r.resultado, 'Revisão técnica');
  assert.equal(item(r, 'Classe: nociva tolerada')[0].sit, 'revisao');
  assert.match(item(r, 'Massa da amostra (referência)')[0].txt, /análise excepcional: 400 g/);
  // excesso vale mesmo em amostra menor
  const exc = { ...pouca, observacao: '20 Avena fatua', analises: { ...pouca.analises, 'OUTRAS ESPECIES': 20 } };
  assert.equal(f.invConformidadeSementes(exc).resultado, 'Não conforme');
});

test('com limites conferidos: pureza abaixo do mínimo reprova; Brassica rapa sem variedade só reprova se exceder em qualquer classe', () => {
  const f = carregar(FICT);
  assert.equal(f.invConformidadeSementes(lote(['X', 96.9, 0, null])).resultado, 'Não conforme');
  // 7 B. rapa: cabe como cultivada (5) + silvestre (4)? 7 ≤ 10+4+5 → não prova excesso → revisão
  assert.equal(f.invConformidadeSementes(comMassa(lote(['X', 99, 7, '7 Brassica rapa'], { germinacao: 90 }), 500)).resultado, 'Revisão técnica');
  // 30 B. rapa > 10 + 4 + 5 em qualquer classificação → Não conforme
  assert.equal(f.invConformidadeSementes(comMassa(lote(['X', 99, 30, '30 Brassica rapa'], { germinacao: 90 }), 500)).resultado, 'Não conforme');
});

test('soma divergente continua em Revisão técnica mesmo com limites conferidos', () => {
  const f = carregar(FICT);
  const r = f.invConformidadeSementes(lote(['X', 99, 6, '30 Brassica rapa + 126 Avena fatua + 6 trigos']));
  assert.equal(r.resultado, 'Revisão técnica');
  assert.ok(!r.itens.some(i => i.sit === 'falha'));
});

test('campo status gravado e dados do lote não mudam', () => {
  const f = carregar(FICT);
  const l = comMassa(lote(PGW[0], { germinacao: 95, status: 'Aprovado' }), 500);
  const antes = JSON.stringify(l);
  assert.equal(f.invConformidadeSementes(l).resultado, 'Não conforme');
  f.invConformidadeHtml(l);
  assert.equal(JSON.stringify(l), antes);
  assert.equal(l.status, 'Aprovado');
});

test('grão continua no Anexo VI da IN 45 (massa 1.000 g), sem mistura com o padrão de forrageira', () => {
  const f = carregar(FICT);
  const ctxRnc = f.invConformidadeSementes({ cultura: 'AVEIA BRANCA', cultivar: 'URS CORONA', categoria: 'S2', analises: {} });
  assert.equal(ctxRnc.selo, 'Parecer');                                   // fora do RNC conferido: nenhum padrão
  assert.equal(ctxRnc.resultado, 'Aguardando análises');                 // sem análise lançada
  const comAnalise = f.invConformidadeSementes({ cultura: 'AVEIA BRANCA', cultivar: 'URS CORONA', categoria: 'S2', analises: { 'PUREZA': 99, 'OUTRAS ESPECIES': 0 } });
  assert.equal(comAnalise.resultado, 'Revisão técnica');                  // com análise: aptidão precisa ser conferida
});

test('MASSA (g) lançada diferente da referência (ex.: 1.000 g na forrageira) → análise excepcional, Revisão técnica, sem conversão', () => {
  const f = carregar();
  for (const d of PGW) {
    const l = lote(d); l.analises['Massa (g)'] = 1000;
    const r = f.invConformidadeSementes(l);
    assert.equal(r.resultado, 'Revisão técnica', d[0]);
    assert.match(item(r, 'Massa da amostra (referência)')[0].txt, /análise excepcional: 1\.000 g lançada, referência DOSN 600 g/);
    assert.match(item(r, 'Classe: nociva tolerada')[0].txt, /máximo 12 em 600 g \(massa lançada diferente da referência: sem conclusão\)/);
    assert.ok(!r.itens.some(i => i.sit === 'falha'));
  }
  // lançada igual à referência da DOSN (600 g) → rotina normal
  const l600 = lote(PGW[1]); l600.analises['Massa (g)'] = 600;
  assert.equal(f.invConformidadeSementes(l600).resultado, 'Não conforme');
  // amostra menor que a referência que já passa do máximo → reprova
  const l300 = lote(PGW[1]); l300.analises['Massa (g)'] = 300;
  assert.equal(f.invConformidadeSementes(l300).resultado, 'Não conforme');
});

// ---- dados como estão hoje no Firestore (sync de 04/12 10:52) e como ficam após nova sincronização ----
const FS_PGW = [['PGWS226002', 99.8, 6], ['PGWS226002A', 99.4, 2], ['PGWS226002B', 99.5, 3], ['PGWS226002C', 99.2, 1], ['PGWS226002D', 98.8, 5]];

test('lote sem nenhuma análise → Aguardando análises, mesmo com MASSA (g) lançada (27AB50–57)', () => {
  const f = carregar();
  for (const [cv, cat] of [['IPR ESMERALDA', 'S1'], ['IPR ESMERALDA', 'C2'], ['PGA0155', 'S2']]) {
    const l = { cultura: 'Aveia Branca', cultivar: cv, categoria: cat, germinacao: null, status: null, analises: { 'Massa (g)': 1000 } };
    const r = f.invConformidadeSementes(l);
    assert.equal(r.resultado, 'Aguardando análises', cv + ' ' + cat);
    assert.ok(!r.itens.some(i => i.sit === 'revisao'), cv);
    assert.match(f.invConformidadeHtml(l), /class="inv-conf-selo agu">IN 44: Aguardando análises<\/span><span class="inv-conf-motivo agu">/);
  }
});

test('MASSA (g) não aparece em Outras análises (referência é interna da norma); demais resultados continuam', () => {
  const f = carregar();
  const h = f.invAnalisesOutras({ analises: { 'Massa (g)': 1000, 'PUREZA': 99.4, 'OUTRAS ESPECIES': 70, 'PESO DA AMOSTRA (g)': 600, 'UMIDADE': 12.4 } });
  assert.ok(!/Massa|PESO DA AMOSTRA/.test(h));
  assert.match(h, /PUREZA/); assert.match(h, /OUTRAS ESPECIES/); assert.match(h, /UMIDADE/);
});

test('Firestore desatualizado (OUTRAS ESPÉCIES 6, 2, 3, 1, 5): divergência com a OBSERVAÇÃO → Revisão técnica, sem reprovação', () => {
  const f = carregar();
  FS_PGW.forEach(([id, pur, oe], i) => {
    const r = f.invConformidadeSementes(lote([id, pur, oe, PGW[i][3]]));
    assert.equal(r.resultado, 'Revisão técnica', id);
    assert.ok(!r.itens.some(x => x.sit === 'falha'), id);
  });
});

test('motivo visível no parecer: Não conforme mostra o limite comprovado; detalhe separa avaliação normativa e identificação do laboratório', () => {
  const f = carregar();
  const h = f.invConformidadeHtml(comMassa(lote(PGW[0]), 600));
  assert.match(h, /IN 44: Não conforme \(limite comprovado\)/);
  assert.match(h, /class="inv-conf-motivo no">nociva tolerada: 126 sementes identificadas na OBSERVAÇÃO · máximo 12 em 600 g/);
  assert.ok(h.indexOf('<h5>Avaliação normativa</h5>') < h.indexOf('<h5>Identificação lançada pelo laboratório</h5>'));
  const lab = h.slice(h.indexOf('<h5>Identificação lançada'));
  assert.match(lab, /30 Brassica rapa \+ 126 Avena fatua \+ 6 trigos/);
});
