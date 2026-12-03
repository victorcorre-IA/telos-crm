import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const fixture = JSON.parse(await readFile(new URL('../apps/api/test/fixtures/waha-noweb-message.json', import.meta.url), 'utf8'));
const chave = process.env.WAHA_WEBHOOK_HMAC_KEY;
if (!chave || process.env.FIREBASE_PROJECT_ID !== 'demo-telos') throw new Error('Use o ambiente local.');
const texto = process.argv[2] ?? fixture.payload.body;
const chatId = process.env.TELOS_DEMO_CHAT_ID ?? fixture.payload.from;
if (!/^\d+@(lid|c\.us)$/.test(chatId) || !texto.trim()) throw new Error('Informe um Contato e uma mensagem de demonstração.');
const id = randomUUID().replaceAll('-', '');
fixture.id = 'evt_' + id;
fixture.payload.id = 'false_' + chatId + '_' + id;
fixture.payload.from = chatId;
fixture.payload.body = texto;
fixture.payload.timestamp = Date.now() / 1000;
fixture.payload._data.key.remoteJid = chatId;
fixture.payload._data.key.id = id;
fixture.payload._data.message.conversation = texto;

const linhas = new Map([
  ['a', { token: 'token-publico-dist-a', sessao: 'telos-dist-a' }],
  ['b', { token: 'token-publico-dist-b', sessao: 'telos-dist-b' }],
  ['ia', { token: 'token-publico-ia-a', sessao: 'telos-ia-a' }],
  ['devolucao', { token: 'token-publico-devolucao-a', sessao: 'telos-devolucao-a' }],
]);
const linha = process.env.TELOS_DEMO_LINHA;
const demo = linha ? linhas.get(linha) : { token: 'token-publico-da-linha-demo', sessao: fixture.session };
if (!demo) throw new Error('A Linha de demonstração deve ser a, b, ia ou devolucao.');
fixture.session = demo.sessao;
if (process.env.TELOS_DEMO_NOME) fixture.payload._data.pushName = process.env.TELOS_DEMO_NOME;

const corpo = JSON.stringify(fixture);
const resposta = await fetch('http://127.0.0.1:3001/webhooks/waha/' + demo.token, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-webhook-hmac': createHmac('sha512', chave).update(corpo).digest('hex') },
  body: corpo,
  signal: AbortSignal.timeout(12_000),
});
if (resposta.status !== 200) throw new Error(`Webhook respondeu HTTP ${resposta.status}`);
process.stdout.write('Mensagem de demonstração recebida. Veja a Central.\n');
