// Status de qualidade dos lotes de Inverno com a MESMA função da tela (index.html → invStatusQualidade),
// para a Central de Lotes não ter uma segunda regra. Só leitura: não grava nada.
// Uso: node scripts/status_qualidade_inverno.mjs < lotes.json  →  [{"status": "...", "motivo": "..."}, ...]
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function trecho(ini, fim) {
  const a = html.indexOf(ini), b = html.indexOf(fim, a + 1);
  if (a < 0 || b < 0) throw new Error('trecho não encontrado no index.html: ' + ini);
  return html.slice(a, b);
}
const codigo = trecho('function invBenefEsc(v)', '\n}\n') + '\n}\n' +
  trecho('// Resultados laboratoriais do Inverno na mesma linha', '// -------- LOTES DETALHADOS --------') +
  '\nthis.invStatusQualidade = invStatusQualidade;';
const ctx = {};
vm.createContext(ctx);
vm.runInContext(codigo, ctx);

const lotes = JSON.parse(fs.readFileSync(0, 'utf8') || '[]');
if (!Array.isArray(lotes)) throw new Error('entrada deve ser uma lista de lotes');
const saida = lotes.map(l => {
  const s = ctx.invStatusQualidade(l || {});
  return { status: s.status, motivo: s.motivo };
});
process.stdout.write(JSON.stringify(saida));
