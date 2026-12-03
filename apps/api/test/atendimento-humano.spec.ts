import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { configurarHttp } from '../src/http.js';

const senha = 'Atendimento-demo-123!';
const projeto = 'demo-telos';
const chave = 'chave-publica-apenas-para-o-teste-do-webhook';
const admin = initializeApp({ projectId: projeto }, 'teste-atendimento-humano');
const db = getFirestore(admin);
const auth = getAuth(admin);
const chamadas: { chatId: string; text: string; session: string }[] = [];
const pausas = new Map<string, Promise<void>>();
const waha = createServer(async (request, response) => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of request) chunks.push(chunk);
  const dados = z
    .object({ chatId: z.string(), text: z.string(), session: z.string() })
    .parse(JSON.parse(Buffer.concat(chunks).toString()));
  chamadas.push(dados);
  await pausas.get(dados.chatId);
  response.setHeader('content-type', 'application/json');
  response.statusCode =
    request.url === '/api/sendText'
      ? dados.text === 'Incerta'
        ? 504
        : 201
      : 404;
  response.end(JSON.stringify({ id: 'saida-' + randomUUID() }));
});

let app: NestExpressApplication;
let base: string;
let servidor: string;
const fixture = JSON.parse(
  await readFile(
    new URL('./fixtures/waha-noweb-message.json', import.meta.url),
    'utf8',
  ),
);
const hash = (...valores: (string | number)[]) =>
  createHash('sha256').update(JSON.stringify(valores)).digest('hex');

beforeAll(async () => {
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBeTruthy();
  process.env.FIREBASE_PROJECT_ID = projeto;
  process.env.WAHA_WEBHOOK_HMAC_KEY = chave;
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3000';
  await new Promise<void>((resolver) => waha.listen(0, '127.0.0.1', resolver));
  const endereco = waha.address();
  if (!endereco || typeof endereco === 'string')
    throw new Error('WAHA de teste indisponível.');
  servidor = 'http://127.0.0.1:' + endereco.port;
  const { AppModule } = await import('../src/app.module.js');
  const modulo = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modulo.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configurarHttp(app);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});
afterAll(async () => {
  await app?.close();
  await new Promise<void>((resolver) => waha.close(() => resolver()));
  await deleteApp(admin);
});

async function operador(
  empresaId: string,
  papel: 'gestor' | 'atendente' = 'atendente',
) {
  const email = randomUUID() + '@example.test';
  const { uid } = await auth.createUser({ email, password: senha });
  await auth.setCustomUserClaims(uid, { empresaId, papel, trocarSenha: false });
  await db.doc(`empresas/${empresaId}/atendentes/${uid}`).set({
    nome: papel,
    email,
    ativo: true,
    papel,
    primeiroAcessoEm: new Date(),
    conversasAbertas: 0,
  });
  const resposta = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: senha, returnSecureToken: true }),
      signal: AbortSignal.timeout(5_000),
    },
  );
  return {
    uid,
    token: z.object({ idToken: z.string() }).parse(await resposta.json())
      .idToken,
  };
}

async function cenario() {
  const empresaId = 'empresa-atend-' + randomUUID();
  const linhaId = 'linha';
  const chatId =
    String(
      BigInt('0x' + randomUUID().replaceAll('-', ''))
        .toString()
        .slice(0, 15),
    ) + '@lid';
  const token = randomUUID();
  const empresa = db.doc('empresas/' + empresaId);
  await empresa.set({
    nome: 'Empresa de teste',
    fuso: 'America/Sao_Paulo',
    status: 'ativa',
  });
  await empresa.collection('linhas').doc(linhaId).set({
    nome: 'Linha',
    telefone: '0',
    wahaServidor: servidor,
    wahaSessao: 'telos-local',
    status: 'ativa',
  });
  await db
    .doc('webhooksWaha/' + createHash('sha256').update(token).digest('hex'))
    .set({ empresaId, linhaId });
  const conversaId = hash(linhaId, hash(empresaId, chatId));
  const conversa = empresa.collection('conversas').doc(conversaId);

  async function receber(texto: string, timestamp = Date.now() / 1000) {
    const mensagemId = 'entrada-' + randomUUID();
    const body = JSON.stringify({
      ...fixture,
      payload: {
        ...fixture.payload,
        id: mensagemId,
        from: chatId,
        timestamp,
        body: texto,
      },
    });
    const resposta = await fetch(base + '/webhooks/waha/' + token, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-hmac': createHmac('sha512', chave)
          .update(body)
          .digest('hex'),
      },
      body,
      signal: AbortSignal.timeout(12_000),
    });
    expect(resposta.status).toBe(200);
  }
  await receber('Quero saber sobre meu pedido');
  return {
    empresaId,
    linhaId,
    chatId,
    conversa,
    receber,
    rota: '/conversas/' + conversaId,
  };
}

function api(rota: string, token: string, body?: unknown) {
  return fetch(base + rota, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
}

it('só um Atendente assume, outro perde acesso ao histórico e Gestor pode assumir a partir do estado atual', async () => {
  const caso = await cenario();
  const [ana, bruno, gestor, externo] = await Promise.all([
    operador(caso.empresaId),
    operador(caso.empresaId),
    operador(caso.empresaId, 'gestor'),
    operador('outra-empresa'),
  ]);
  expect((await api(caso.rota + '/mensagens', ana.token)).status).toBe(200);
  expect((await api(caso.rota + '/mensagens', externo.token)).status).toBe(404);
  const esperado = { donoId: null, revisao: 0 };
  const resultados = await Promise.all([
    api(caso.rota + '/assumir', ana.token, esperado),
    api(caso.rota + '/assumir', bruno.token, esperado),
  ]);
  expect(resultados.map(({ status }) => status).sort()).toEqual([204, 409]);
  const [dono, outro] =
    resultados[0].status === 204 ? [ana, bruno] : [bruno, ana];
  expect((await api(caso.rota + '/mensagens', outro.token)).status).toBe(403);
  expect(
    (
      await api(caso.rota + '/assumir', gestor.token, {
        donoId: dono.uid,
        revisao: 0,
      })
    ).status,
  ).toBe(204);
  expect((await api(caso.rota + '/mensagens', dono.token)).status).toBe(403);
  expect((await caso.conversa.get()).data()).toMatchObject({
    donoId: gestor.uid,
    estado: 'comAtendente',
    revisao: 0,
  });
  expect(
    (
      await db.doc(`empresas/${caso.empresaId}/atendentes/${dono.uid}`).get()
    ).get('conversasAbertas'),
  ).toBe(0);
}, 25_000);

async function enviar(
  caso: Awaited<ReturnType<typeof cenario>>,
  token: string,
  texto: string,
  operacaoId = randomUUID(),
) {
  const resposta = await api(caso.rota + '/responder', token, {
    revisao: 0,
    texto,
    operacaoId,
  });
  expect(resposta.status).toBe(202);
  const { mensagemId } = z
    .object({ mensagemId: z.string() })
    .parse(await resposta.json());
  const eventId = hash('message.send.requested', mensagemId);
  return {
    eventId,
    mensagemId,
    ref: caso.conversa.collection('mensagens').doc(mensagemId),
  };
}

async function assumir(
  caso: Awaited<ReturnType<typeof cenario>>,
  token: string,
) {
  expect(
    (await api(caso.rota + '/assumir', token, { donoId: null, revisao: 0 }))
      .status,
  ).toBe(204);
}

function horario(utc: number) {
  const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000);
  amanha.setUTCHours(utc, 0, 0, 0);
  return amanha;
}

it('agenda fora da janela, preserva a ordem e o intervalo da Linha e deduplica o envio', async () => {
  const caso = await cenario();
  const { token } = await operador(caso.empresaId);
  await assumir(caso, token);
  const op = randomUUID();
  const primeira = await enviar(caso, token, 'Primeira resposta', op);
  expect((await enviar(caso, token, 'Primeira resposta', op)).mensagemId).toBe(
    primeira.mensagemId,
  );
  const segunda = await enviar(caso, token, 'Segunda resposta');
  const { ProcessarEnvio } =
    await import('../src/modules/conversas/application/processar-envio.js');
  const worker = app.get(ProcessarEnvio);
  const entregas = () =>
    chamadas.filter(({ chatId }) => chatId === caso.chatId);

  const abertura = horario(10);
  expect(
    (await worker.executar(segunda.eventId, horario(3)))?.disponivelEm,
  ).toEqual(abertura);
  expect(
    (await worker.executar(primeira.eventId, horario(3)))?.disponivelEm,
  ).toEqual(abertura);
  expect(entregas()).toHaveLength(0);

  await worker.executar(segunda.eventId, abertura);
  expect(entregas()).toHaveLength(0);
  let liberarWaha: () => void = () => {};
  pausas.set(
    caso.chatId,
    new Promise<void>((resolve) => {
      liberarWaha = resolve;
    }),
  );
  const envioEmCurso = worker.executar(primeira.eventId, abertura);
  try {
    await expect.poll(() => entregas().length, { timeout: 4_000 }).toBe(1);
    await worker.executar(primeira.eventId, abertura);
    expect(entregas()).toHaveLength(1);
  } finally {
    liberarWaha();
    pausas.delete(caso.chatId);
    await envioEmCurso;
  }
  await worker.executar(primeira.eventId, abertura);
  expect(entregas().map(({ text }) => text)).toEqual(['Primeira resposta']);
  expect((await primeira.ref.get()).get('estadoEnvio')).toBe('enviada');

  await worker.executar(segunda.eventId, new Date(abertura.getTime() + 600));
  expect(entregas()).toHaveLength(1);
  const prazoEvento = (await db.doc('outbox/' + segunda.eventId).get())
    .get('disponivelEm')
    .toDate();
  const linha = await db
    .doc(`empresas/${caso.empresaId}/linhas/${caso.linhaId}`)
    .get();
  const prazoLinha = linha.get('proximoEnvioEm').toDate();
  const confirmadaEm = (await caso.conversa.get())
    .get('ultimaMensagem.enviadaEm')
    .toDate();
  const intervalo = prazoLinha.getTime() - confirmadaEm.getTime();
  expect(intervalo).toBeGreaterThanOrEqual(1_200);
  expect(intervalo).toBeLessThanOrEqual(2_000);
  const vencimento = Math.max(prazoEvento.getTime(), prazoLinha.getTime());
  await worker.executar(segunda.eventId, new Date(vencimento + 1));
  expect(entregas().map(({ text }) => text)).toEqual([
    'Primeira resposta',
    'Segunda resposta',
  ]);
  expect((await segunda.ref.get()).get('estadoEnvio')).toBe('enviada');
}, 25_000);

it('bloqueia o que já estava na fila e novas respostas após receber um Opt-out', async () => {
  const caso = await cenario();
  const { token } = await operador(caso.empresaId);
  await assumir(caso, token);
  const resposta = await enviar(caso, token, 'Já estava na fila');
  await caso.receber('Por favor, não quero mais receber mensagens.');
  const { ProcessarEnvio } =
    await import('../src/modules/conversas/application/processar-envio.js');
  await app.get(ProcessarEnvio).executar(resposta.eventId, horario(14));

  expect((await resposta.ref.get()).get('estadoEnvio')).toBe('bloqueada');
  expect(chamadas.filter(({ chatId }) => chatId === caso.chatId)).toHaveLength(
    0,
  );
  const bloqueio = await api(caso.rota + '/responder', token, {
    texto: 'Não deve sair',
    revisao: 0,
    operacaoId: randomUUID(),
  });
  expect(bloqueio.status).toBe(409);
  expect(await bloqueio.json()).toMatchObject({ codigo: 'OPT_OUT' });
  expect(
    await (await api(caso.rota + '/mensagens', token)).json(),
  ).toMatchObject({ optOut: true });
}, 25_000);

it('registra como incerto e não repete uma chamada sem resultado conhecido do WAHA', async () => {
  const caso = await cenario();
  const { token } = await operador(caso.empresaId);
  await assumir(caso, token);
  const resposta = await enviar(caso, token, 'Incerta');
  const { ProcessarEnvio } =
    await import('../src/modules/conversas/application/processar-envio.js');
  const worker = app.get(ProcessarEnvio);
  await worker.executar(resposta.eventId, horario(14));
  await worker.executar(resposta.eventId, horario(15));
  expect((await resposta.ref.get()).get('estadoEnvio')).toBe('incerta');
  expect(chamadas.filter(({ chatId }) => chatId === caso.chatId)).toHaveLength(
    1,
  );
}, 25_000);

it('recupera uma reserva vencida sem disparar outra chamada ao WAHA', async () => {
  const caso = await cenario();
  const { token } = await operador(caso.empresaId);
  await assumir(caso, token);
  const resposta = await enviar(caso, token, 'Pendente ao reiniciar');
  const { EnviosRepository } =
    await import('../src/modules/conversas/infra/envios.repository.js');
  const { ProcessarEnvio } =
    await import('../src/modules/conversas/application/processar-envio.js');
  const agora = horario(14);
  const reserva = await app
    .get(EnviosRepository)
    .preparar(resposta.eventId, agora, 1_300);
  expect(reserva.tipo).toBe('enviar');
  await app
    .get(ProcessarEnvio)
    .executar(resposta.eventId, new Date(agora.getTime() + 31_000));
  expect((await resposta.ref.get()).get('estadoEnvio')).toBe('incerta');
  expect(chamadas.filter(({ chatId }) => chatId === caso.chatId)).toHaveLength(
    0,
  );
  expect((await api('/interno/envios/recuperar', token, {})).status).toBe(401);
}, 25_000);

it('pagina o histórico em 30 mensagens usando o cursor da própria Conversa', async () => {
  const caso = await cenario();
  const { token } = await operador(caso.empresaId);
  const batch = db.batch();
  for (let i = 1; i <= 31; i += 1) {
    const data = new Date(Date.now() - 120_000 + i * 1_000);
    batch.create(caso.conversa.collection('mensagens').doc('historico-' + i), {
      atendimentoId: 'anterior',
      enviadaEm: data,
      recebidaEm: data,
      texto: 'Histórico ' + i,
      bruta: 'privada',
    });
  }
  await batch.commit();
  const { mensagensPainelSchema } = await import('@telos/contracts');
  const pagina = mensagensPainelSchema.parse(
    await (await api(caso.rota + '/mensagens', token)).json(),
  );
  expect(pagina.mensagens).toHaveLength(30);
  expect(pagina.mensagens[0].texto).toBe('Quero saber sobre meu pedido');
  expect(pagina.mensagens[29].id).toBe('historico-3');
  const segunda = mensagensPainelSchema.parse(
    await (
      await api(caso.rota + '/mensagens?antes=' + pagina.proximo, token)
    ).json(),
  );
  expect(segunda.mensagens.map(({ id }) => id)).toEqual([
    'historico-2',
    'historico-1',
  ]);
  expect(segunda.proximo).toBeNull();
}, 25_000);
