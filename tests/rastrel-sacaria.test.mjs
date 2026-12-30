// RASTREL › Sacaria (pilhas em SC): regras puras da página e encaixe no mapa — sem navegador.
// Rodar: node --test tests/rastrel-sacaria.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../rastrel/index.html', import.meta.url), 'utf8');
const ini = html.indexOf('srcdoc="') + 8, fim = html.indexOf('"', ini);
const pagina = html.slice(0, ini) + html.slice(fim);
const mapa = html.slice(ini, fim).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const trecho = (txt, a, b) => { const i = txt.indexOf(a), j = txt.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return txt.slice(i, j); };
const P = (() => { const ctx = {}; vm.createContext(ctx);
  vm.runInContext(trecho(pagina, '/* RASTREL_SACARIA_V1', '/* /RASTREL_SACARIA_V1 */') + trecho(pagina, '/* RASTREL_PENEIRA_PILHA_V1 —', '/* /RASTREL_PENEIRA_PILHA_V1 */') +
    '\nthis.f={sacInt,validarNovaSacaria,dadosNovaSacaria,motivoSemSaidaSacaria,dadosSaidaSacaria,dadosMoverSacaria};', ctx); return ctx.f; })();
const app = [...mapa.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function blockCard('));
const M = (() => { const ctx = {}; vm.createContext(ctx);
  vm.runInContext('function filasMapa(b){return Math.max(1,Number(b&&b.filas)||0,...((b&&b.pilhas)||[]).filter(p=>!p.live).map(p=>(Number(p.file)||0)+1));}\n' +
    trecho(app, '/* RASTREL_SACARIA_MAPA_V1', '/* /RASTREL_SACARIA_MAPA_V1 */') + '\nthis.f={pilhaDaSacaria,encaixarSacaria};', ctx); return ctx.f; })();
const plain = o => JSON.parse(JSON.stringify(o));
const U = { nome: 'Maria Op', email: 'm@x', uid: 'op' };
const novo = (x = {}) => ({ armazem: 'Armazém 3', bloco: 'A3B1', filas: 2, fila: '2', cultivar: '95Y95IPRO', lote: '26s700a', categoria: 's1', peneira: '', tratamento: 'TSI A', especie: 'Soja', qtd: '40', obs: '', ...x });

test('cadastro: só sacas inteiras; cultivar, lote, categoria e bloco obrigatórios', () => {
  assert.deepEqual(plain(P.validarNovaSacaria(novo()).erros), []);
  assert.match(P.validarNovaSacaria(novo({ qtd: '2,5' })).erros.join(), /número inteiro de sacas/);
  assert.match(P.validarNovaSacaria(novo({ qtd: '10BB' })).erros.join(), /número inteiro de sacas/);
  assert.match(P.validarNovaSacaria(novo({ qtd: '0' })).erros.join(), /maior que zero/);
  assert.match(P.validarNovaSacaria(novo({ lote: ' ' })).erros.join(), /lote/);
  assert.match(P.validarNovaSacaria(novo({ categoria: '' })).erros.join(), /categoria/);
  assert.match(P.validarNovaSacaria(novo({ fila: '3' })).erros.join(), /Fila inválida/);
});

test('cadastro grava a pilha em SC e o registro de entrada ligados', () => {
  const d = P.dadosNovaSacaria(novo(), U, 'TS', { sacaria: 'S1', mov: 'M1' });
  assert.deepEqual(plain(d.sacaria), { tipo: 'pilha', unidade: 'SC', lote: '26S700A', cultivar: '95Y95IPRO', categoria: 'S1', peneira: '', tratamento: 'TSI A', tsi: true,
    especie: 'Soja', armazem: 'Armazém 3', bloco: 'A3B1', fila: 2, saldo_sc: 40, inicial_sc: 40, status: 'em_estoque',
    criado_por: { operador: 'Maria Op', operador_email: 'm@x', operador_uid: 'op' }, criado_em: 'TS', atualizado_em: 'TS', ultimo_mov: 'M1' });
  assert.equal(d.mov.tipo, 'entrada'); assert.equal(d.mov.sacaria_id, 'S1'); assert.equal(d.mov.unidade, 'SC');
  assert.equal(d.mov.saldo_antes, 0); assert.equal(d.mov.saldo_depois, 40); assert.equal(d.mov.qtd_sc, 40);
});

test('saída: 40 − 3 = 37; total esgota; nunca abaixo de zero', () => {
  const s = { id: 'S1', lote: '26S700A', cultivar: '95Y95IPRO', categoria: 'S1', armazem: 'Armazém 3', bloco: 'A3B1', fila: 2, saldo_sc: 40, status: 'em_estoque' };
  assert.equal(P.motivoSemSaidaSacaria(s, 3), '');
  const d = P.dadosSaidaSacaria(s, 3, 'Expedição', 'OC 7899', U, 'TS', 'M2');
  assert.deepEqual(plain(d.upd), { saldo_sc: 37, status: 'em_estoque', atualizado_em: 'TS', ultimo_mov: 'M2' });
  assert.equal(d.mov.saldo_antes, 40); assert.equal(d.mov.saldo_depois, 37); assert.equal(d.mov.qtd_sc, 3); assert.equal(d.mov.destino, 'Expedição');
  assert.equal(P.dadosSaidaSacaria(s, 40, 'Expedição', '', U, 'TS', 'M3').upd.status, 'esgotado');
  assert.match(P.motivoSemSaidaSacaria(s, 41), /maior que o saldo \(40 SC\)/);
  assert.match(P.motivoSemSaidaSacaria(s, P.sacInt('1,5')), /quantidade inválida/);
  assert.match(P.motivoSemSaidaSacaria({ ...s, status: 'esgotado' }, 1), /esgotada/);
  assert.match(P.motivoSemSaidaSacaria(null, 1), /não encontrada/);
});

test('mover muda só o local e registra de onde veio', () => {
  const s = { id: 'S1', lote: 'L', cultivar: 'C', armazem: 'Armazém 3', bloco: 'A3B1', fila: 2, saldo_sc: 37, status: 'em_estoque' };
  const d = P.dadosMoverSacaria(s, { armazem: 'Armazém 4', bloco: 'A4B2', fila: 1 }, '', U, 'TS', 'M4');
  assert.deepEqual(plain(d.upd), { armazem: 'Armazém 4', bloco: 'A4B2', fila: 1, atualizado_em: 'TS', ultimo_mov: 'M4' });
  assert.deepEqual(plain(d.mov.de), { armazem: 'Armazém 3', bloco: 'A3B1', fila: 2 });
  assert.equal(d.mov.saldo_antes, 37); assert.equal(d.mov.saldo_depois, 37);
});

test('mapa: pilha de sacas entra no bloco e na fila certos, em SC', () => {
  const blocos = [{ id: 'A3B1', filas: 2, pilhas: [{ lote: 'X', qtd: '9BB', file: 0 }] }, { id: 'A3B2', pilhas: [] }];
  const fora = M.encaixarSacaria(blocos, 'Armazém 3', [
    { id: 'S1', armazem: 'Armazém 3', bloco: 'a3b1', fila: 2, lote: '26S700A', cultivar: '95Y95IPRO', categoria: 'S1', saldo_sc: 37, status: 'em_estoque', tsi: true, tratamento: 'TSI A' },
    { id: 'S2', armazem: 'Armazém 3', bloco: 'A3B2', fila: 5, lote: 'L2', cultivar: 'C', saldo_sc: 1, status: 'em_estoque' },
    { id: 'S3', armazem: 'Armazém 3', bloco: 'A3B1', fila: 1, lote: 'L3', saldo_sc: 0, status: 'esgotado' },
    { id: 'S4', armazem: 'Armazém 4', bloco: 'A3B1', fila: 1, lote: 'L4', saldo_sc: 5, status: 'em_estoque' },
    { id: 'S5', armazem: 'Armazém 3', bloco: 'ZZZ', fila: 1, lote: 'L5', saldo_sc: 5, status: 'em_estoque' },
  ]);
  const p = blocos[0].pilhas[1];
  assert.equal(blocos[0].pilhas.length, 2);
  assert.equal(p.sacaria, true); assert.equal(p.sacaria_id, 'S1'); assert.equal(p.qtd, '37SC'); assert.equal(p.file, 1); assert.ok(!p.live);
  assert.equal(blocos[0].pilhas[0].qtd, '9BB');              // pilha BB do Excel intacta
  assert.equal(blocos[1].pilhas[0].file, 0);                  // fila inexistente → fila 1
  assert.deepEqual(plain(fora.map(s => s.id)), ['S5']);       // sem bloco: avisado, não some
});
