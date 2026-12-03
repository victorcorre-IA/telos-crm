import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const fixture = await readFile(new URL('../apps/api/test/fixtures/waha-noweb-message.json', import.meta.url), 'utf8');
const chave = process.env.WAHA_WEBHOOK_HMAC_KEY;
if (!chave || process.env.FIREBASE_PROJECT_ID !== 'demo-telos') throw new Error('Use o ambiente local.');
const corpo = fixture.replaceAll('AAAAAAAAAAAAAAAAAAAAAAAA', randomUUID());
const resposta = await fetch('http://127.0.0.1:3001/webhooks/waha/token-publico-da-linha-demo', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-webhook-hmac': createHmac('sha512', chave).update(corpo).digest('hex') },
  body: corpo,
  signal: AbortSignal.timeout(12_000),
});
if (resposta.status !== 200) throw new Error(`Webhook respondeu HTTP ${resposta.status}`);
process.stdout.write('Mensagem de demonstração recebida. Veja a Central.\n');
