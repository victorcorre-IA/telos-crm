import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { z } from 'zod';
import { configurarHttp } from '../src/http.js';

const projeto = 'demo-telos';
const chave = 'chave-publica-apenas-para-o-teste-do-webhook';
const empresaId = 'empresa-webhook';
const linhaId = 'linha-webhook';
const token = 'token-de-teste-do-webhook';
const fixture = await readFile(
  new URL('./fixtures/waha-noweb-message.json', import.meta.url),
  'utf8',
);
const linha = {
  nome: 'Linha',
  telefone: '550000000001',
  wahaServidor: 'http://localhost:3002',
  wahaSessao: 'telos-local',
  status: 'ativa',
};
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

let app: NestExpressApplication;
let firestore: Firestore;
let url: string;
const admin = initializeApp({ projectId: projeto }, 'teste-webhook');

beforeAll(async () => {
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBeTruthy();
  process.env.FIREBASE_PROJECT_ID = projeto;
  process.env.WAHA_WEBHOOK_HMAC_KEY = chave;
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3000';

  firestore = getFirestore(admin);
  const { AppModule } = await import('../src/app.module.js');
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = module.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configurarHttp(app);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
});

beforeEach(async () => {
  await Promise.all([
    firestore.doc(`webhooksWaha/${hash(token)}`).set({ empresaId, linhaId }),
    firestore.doc(`empresas/${empresaId}/linhas/${linhaId}`).set(linha),
  ]);
});

afterAll(async () => {
  await app?.close();
  await deleteApp(admin);
});

function entregar(
  raw: string,
  assinatura = createHmac('sha512', chave).update(raw).digest('hex'),
  credencial = token,
) {
  return fetch(`${url}/webhooks/waha/${credencial}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-webhook-hmac': assinatura,
    },
    body: raw,
    signal: AbortSignal.timeout(12_000),
  });
}

function mensagem(chatId: string, id: string) {
  return fixture
    .replaceAll('000000000002@lid', chatId)
    .replaceAll('AAAAAAAAAAAAAAAAAAAAAAAA', id);
}

it('salva uma única mensagem, uma Conversa e um evento em reentregas concorrentes', async () => {
  const chatId = `${BigInt('0x' + randomUUID().replaceAll('-', ''))}@lid`;
  const raw = mensagem(chatId, randomUUID());
  const respostas = await Promise.all([entregar(raw), entregar(raw)]);
  expect(respostas.map(({ status }) => status)).toEqual([200, 200]);

  const contatos = await firestore
    .collection(`empresas/${empresaId}/contatos`)
    .where('whatsappIds', 'array-contains', chatId)
    .get();
  expect(contatos.size).toBe(1);
  expect(contatos.docs[0].data()).toMatchObject({
    donoCarteiraId: null,
    telefone: null,
    origemLinhaId: linhaId,
  });
  const conversas = await firestore
    .collection(`empresas/${empresaId}/conversas`)
    .where('contatoId', '==', contatos.docs[0].id)
    .get();
  expect(conversas.size).toBe(1);
  const conversa = conversas.docs[0];
  expect(conversa.data()).toMatchObject({
    estado: 'aguardandoHumano',
    naoLidas: 1,
    ultimaMensagem: { texto: 'Olá, preciso de atendimento.' },
  });
  const mensagens = await conversa.ref.collection('mensagens').get();
  expect(mensagens.size).toBe(1);
  expect(mensagens.docs[0].get('bruta')).toBe(raw);
  const eventos = await firestore
    .collection('outbox')
    .where('conversaId', '==', conversa.id)
    .get();
  expect(eventos.size).toBe(1);
  expect(eventos.docs[0].data()).toMatchObject({
    tipo: 'message.received',
    empresaId,
    linhaId,
    mensagemId: mensagens.docs[0].id,
  });
}, 20_000);

it('rejeita assinatura, token e sessão incompatíveis', async () => {
  const assinatura = createHmac('sha512', chave).update(fixture).digest('hex');
  expect((await entregar(fixture.trim(), assinatura)).status).toBe(401);
  expect((await entregar(fixture, assinatura, 'token-errado')).status).toBe(
    401,
  );
  expect(
    (await entregar(fixture.replaceAll('telos-local', 'outra-sessao'))).status,
  ).toBe(401);
  expect(
    (await entregar(fixture.replace('"fromMe": false', '"fromMe": "falso"')))
      .status,
  ).toBe(400);
});

it('retorna 503 sem gravar parcialmente e aceita a reentrega após a falha do commit', async () => {
  const chatId = `${BigInt('0x' + randomUUID().replaceAll('-', ''))}@lid`;
  const raw = mensagem(chatId, randomUUID());
  const conversaId = hash(
    JSON.stringify([linhaId, hash(JSON.stringify([empresaId, chatId]))]),
  );
  const mensagemId = z
    .object({ payload: z.object({ id: z.string() }) })
    .parse(JSON.parse(raw)).payload.id;
  const reserva = firestore.doc(
    `outbox/${hash(JSON.stringify(['message.received', empresaId, conversaId, mensagemId]))}`,
  );
  await reserva.create({ reserva: true });

  expect((await entregar(raw)).status).toBe(503);
  expect(
    (await firestore.doc(`empresas/${empresaId}/conversas/${conversaId}`).get())
      .exists,
  ).toBe(false);
  await reserva.delete();

  expect((await entregar(raw)).status).toBe(200);
  expect(
    (
      await firestore
        .doc(
          `empresas/${empresaId}/conversas/${conversaId}/mensagens/${mensagemId}`,
        )
        .get()
    ).exists,
  ).toBe(true);
  expect((await reserva.get()).get('tipo')).toBe('message.received');
}, 20_000);

it('ignora mensagens enviadas pela própria Linha e entradas sem texto de um Contato', async () => {
  expect(
    (await entregar(fixture.replace('"fromMe": false', '"fromMe": true')))
      .status,
  ).toBe(204);
  expect(
    (await entregar(fixture.replace('"hasMedia": false', '"hasMedia": true')))
      .status,
  ).toBe(204);
  expect((await entregar(fixture.replaceAll('@lid', '@g.us'))).status).toBe(
    204,
  );
});
