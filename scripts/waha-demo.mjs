import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const servidor = createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200).end('Simulador WAHA');
    return;
  }
  if (request.method !== 'POST' || request.url !== '/api/sendText') {
    response.writeHead(404).end();
    return;
  }

  try {
    let corpo = '';
    request.setEncoding('utf8');
    for await (const parte of request) {
      corpo += parte;
      if (corpo.length > 32_000) {
        response.writeHead(413).end();
        return;
      }
    }
    const dados = JSON.parse(corpo);
    if (!['telos-local', 'telos-dist-a', 'telos-dist-b', 'telos-ia-a'].includes(dados?.session) || typeof dados.chatId !== 'string' ||
      !/^\d+@(lid|c\.us|s\.whatsapp\.net)$/.test(dados.chatId) ||
      typeof dados.text !== 'string' || !dados.text.trim()) {
      response.writeHead(400).end();
      return;
    }
    response.writeHead(201, { 'content-type': 'application/json' })
      .end(JSON.stringify({ id: 'demo-' + randomUUID() }));
  } catch {
    response.writeHead(400).end();
  }
});

servidor.listen(3004, '127.0.0.1', () => {
  process.stdout.write('Simulador WAHA disponível em http://127.0.0.1:3004. Nenhuma mensagem sai do emulador.\n');
});
