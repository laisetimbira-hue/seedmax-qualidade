'use strict';
// SEEDMAX — Cloud Function "consultaLoteSoja" (2ª geração, HTTP).
// *** NÃO IMPLANTADA. *** Precisa do plano Blaze no projeto seedmax-4c755,
// igual à ponte de login (ponte/README.md). Ver docs/CONSULTA_LOTE_SOJA.md.
//
// Lê SOMENTE a coleção reduzida consulta_lotes_soja/ (gravada pelo robô
// scripts/consulta_lote.py) com a conta de serviço própria da função.
// O navegador nunca fala com o Firestore: as regras continuam negando
// leitura direta da coleção reduzida e de qualidade/.
const crypto = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { criarConsulta, ErroConsulta } = require('./consulta');

const app = initializeApp(); // projeto seedmax; credencial = conta da função (ADC)
const db = getFirestore(app);

// Limite por IP: 30 consultas por janela de 10 minutos. O contador fica em
// consulta_limites/ com o IP em hash (nunca o IP cru) e campo de expiração
// para a política de TTL do Firestore apagar sozinha.
const LIMITE = 30;
const JANELA_MS = 10 * 60 * 1000;

async function conferirLimite(ip) {
  const chave = crypto.createHash('sha256').update(String(ip || 'sem-ip')).digest('hex').slice(0, 32);
  const ref = db.collection('consulta_limites').doc(chave);
  const agora = Date.now();
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const dados = snap.exists ? snap.data() : null;
    const inicioJanela = dados && dados.inicioJanela ? dados.inicioJanela.toMillis() : 0;
    if (!dados || agora - inicioJanela >= JANELA_MS) {
      tx.set(ref, {
        inicioJanela: Timestamp.fromMillis(agora),
        tentativas: 1,
        expiraEm: Timestamp.fromMillis(agora + JANELA_MS)
      });
      return true;
    }
    if ((dados.tentativas || 0) >= LIMITE) return false;
    tx.update(ref, { tentativas: FieldValue.increment(1) });
    return true;
  });
}

const consultar = criarConsulta({
  conferirLimite,
  buscarLote: async (chave) => {
    const snap = await db.collection('consulta_lotes_soja').doc(chave).get();
    return snap.exists ? snap.data() : null;
  },
  registrar: (evento) => logger.info('consultaLoteSoja', evento) // sem lote, sem IP
});

const ORIGENS = new Set([
  'https://app.seedmax.com.br',
  'https://seedmax-4c755.web.app'
]);

exports.consultaLoteSoja = onRequest({
  region: 'southamerica-east1',
  // Conta já existente das funções do projeto (sincronizarBenefInverno),
  // com o mesmo papel mínimo necessário aqui (Cloud Datastore User:
  // ler consulta_lotes_soja/ e gravar consulta_limites/). Reusar evita
  // criar conta nova e conceder IAM amplo à conta do secret do workflow.
  // A conta dedicada consulta-lote@ pode substituir esta depois, criada
  // uma única vez pela dona no console, sem mudar regras nem código além
  // desta linha. NÃO usar ponte-login@: ela pode pedir assinatura de
  // login dos módulos, privilégio que a consulta pública não deve ter.
  serviceAccount: 'sinc-benef-inverno@seedmax-4c755.iam.gserviceaccount.com',
  maxInstances: 2,
  minInstances: 0,
  timeoutSeconds: 10,
  memory: '256MiB',
  invoker: 'public' // o vendedor chama sem login; quem protege é o limite + número exato
}, async (req, res) => {
  const origem = req.get('origin') || '';
  if (ORIGENS.has(origem)) {
    res.set('Access-Control-Allow-Origin', origem);
    res.set('Vary', 'Origin');
  }
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  res.set('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  if (req.method !== 'POST') { res.status(405).json({ erro: 'metodo-nao-permitido' }); return; }

  try {
    const lote = req.body && req.body.lote;
    const resultado = await consultar({ lote, ip: req.ip });
    res.status(200).json(resultado);
  } catch (e) {
    if (e instanceof ErroConsulta) {
      res.status(e.http).json({ erro: e.codigo });
      return;
    }
    logger.error('consultaLoteSoja erro interno', { tipo: e && e.name });
    res.status(500).json({ erro: 'erro-interno' });
  }
});
