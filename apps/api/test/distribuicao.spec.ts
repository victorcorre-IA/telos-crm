import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { getFirestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { configurarHttp } from '../src/http.js';
import { ProcessarDistribuicao } from '../src/modules/distribuicao/application/processar-distribuicao.js';

const projeto = 'demo-telos';
const chave = 'chave-publica-apenas-para-o-teste-do-webhook';
const senha = 'Distribuicao-demo-123!';
const admin = initializeApp(
  {
    projectId: projeto,
    databaseURL: 'https://demo-telos-default-rtdb.firebaseio.com',
  },
  'teste-distribuicao',
);
const db = getFirestore(admin);
const auth = getAuth(admin);
const fixture = JSON.parse(
  await readFile(
    new URL('./fixtures/waha-noweb-message.json', import.meta.url),
    'utf8',
  ),
);
const hash = (...valores: string[]) =>
  createHash('sha256').update(JSON.stringify(valores)).digest('hex');
const agora = new Date(Date.now() + 24 * 60 * 60 * 1_000);
agora.setUTCHours(13, 30, 0, 0);
const jornada = [
  { dia: agora.getUTCDay() || 7, inicio: '09:00', fim: '18:00' },
];

let app: NestExpressApplication;
let base: string;
beforeAll(async () => {
  expect(process.env.FIREBASE_DATABASE_EMULATOR_HOST).toBeTruthy();
  process.env.FIREBASE_PROJECT_ID = projeto;
  process.env.WAHA_WEBHOOK_HMAC_KEY = chave;
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3000';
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
  await deleteApp(admin);
});

async function operador(
  empresaId: string,
  papel: 'gestor' | 'atendente',
  nome: string,
) {
  const email = randomUUID() + '@example.test';
  const { uid } = await auth.createUser({ email, password: senha });
  await auth.setCustomUserClaims(uid, { empresaId, papel, trocarSenha: false });
  const documento = db.doc(`empresas/${empresaId}/atendentes/${uid}`);
  await documento.set({
    nome,
    email,
    papel,
    ativo: true,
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
  const { idToken } = z
    .object({ idToken: z.string() })
    .parse(await resposta.json());
  return {
    uid,
    token: idToken,
    documento,
    async presencia(conexao: string, revisaoAcesso: number | null = 0) {
      const ref = getDatabase(admin).ref(
        `presenca/${empresaId}/${uid}/${conexao}`,
      );
      await ref.set(revisaoAcesso === null ? null : { revisaoAcesso });
    },
  };
}

function api(token: string, rota: string, body?: unknown) {
  return fetch(base + '/distribuicao' + rota, {
    method: body === undefined ? 'GET' : 'PATCH',
    headers: {
      authorization: 'Bearer ' + token,
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

async function cenario() {
  const empresaId = 'empresa-dist-' + randomUUID();
  const empresa = db.doc('empresas/' + empresaId);
  await empresa.create({
    nome: 'Empresa de Distribuição',
    fuso: 'America/Sao_Paulo',
    status: 'ativa',
  });
  const [gestor, ana, bruno] = await Promise.all([
    operador(empresaId, 'gestor', 'Gestor'),
    operador(empresaId, 'atendente', 'Ana'),
    operador(empresaId, 'atendente', 'Bruno'),
  ]);
  const linhas = await Promise.all(
    ['principal', 'segunda'].map(async (linhaId) => {
      const token = randomUUID();
      await empresa.collection('linhas').doc(linhaId).create({
        nome: linhaId,
        telefone: '0',
        wahaServidor: 'http://127.0.0.1:3004',
        wahaSessao: linhaId,
        status: 'ativa',
      });
      await db
        .doc('webhooksWaha/' + createHash('sha256').update(token).digest('hex'))
        .create({ empresaId, linhaId });
      return { linhaId, token };
    }),
  );

  async function receber(
    numero: number,
    contatoChat = String(
      BigInt('0x' + randomUUID().replaceAll('-', ''))
        .toString()
        .slice(0, 15),
    ) + '@lid',
  ) {
    const { linhaId, token } = linhas[numero];
    const mensagemId = 'entrada-' + randomUUID();
    const corpo = JSON.stringify({
      ...fixture,
      session: linhaId,
      payload: {
        ...fixture.payload,
        id: mensagemId,
        from: contatoChat,
        timestamp: Date.now() / 1000,
      },
    });
    const resposta = await fetch(base + '/webhooks/waha/' + token, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-hmac': createHmac('sha512', chave)
          .update(corpo)
          .digest('hex'),
      },
      body: corpo,
      signal: AbortSignal.timeout(12_000),
    });
    expect(resposta.status).toBe(200);
    const contatoId = hash(empresaId, contatoChat);
    const conversaId = hash(linhaId, contatoId);
    const eventId = hash('message.received', empresaId, conversaId, mensagemId);
    const conversa = empresa.collection('conversas').doc(conversaId);
    return { contatoChat, contatoId, conversa, eventId };
  }

  async function habilitar(pessoa: typeof ana, capacidade = 5) {
    expect(
      (
        await api(gestor.token, '/atendentes/' + pessoa.uid, {
          jornada,
          capacidade,
        })
      ).status,
    ).toBe(204);
    expect(
      (await api(pessoa.token, '/meu-plantao', { plantao: true })).status,
    ).toBe(204);
    await pessoa.presencia('aba-principal');
  }
  return { empresaId, gestor, ana, bruno, receber, habilitar };
}

it('distribui a Carteira de leads por Rodízio e depois prioriza o Dono da carteira, sem duplicar atribuições', async () => {
  const { gestor, ana, bruno, receber, habilitar } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  await habilitar(ana);
  await habilitar(bruno);
  await bruno.documento.update({ ultimaAtribuicaoEm: new Date(0) });

  const lead = await receber(0);
  const carteiraLeads = await api(gestor.token, '/carteira?visao=leads');
  expect(await carteiraLeads.json()).toMatchObject({
    contatos: [{ id: lead.contatoId, donoCarteiraId: null }],
  });
  expect(await worker.executar(lead.eventId, agora)).toEqual({
    resultado: 'atribuida',
    uid: ana.uid,
    criterio: 'rodizio',
  });
  expect(await worker.executar(lead.eventId, agora)).toEqual({
    resultado: 'ignorada',
  });
  expect((await ana.documento.get()).get('conversasAbertas')).toBe(1);

  expect(
    (
      await api(ana.token, '/contatos/' + lead.contatoId + '/carteira', {
        donoCarteiraId: ana.uid,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await api(gestor.token, '/contatos/' + lead.contatoId + '/carteira', {
        donoCarteiraId: 'uid-de-outra-empresa',
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await api(gestor.token, '/contatos/' + lead.contatoId + '/carteira', {
        donoCarteiraId: bruno.uid,
      })
    ).status,
  ).toBe(204);
  expect((await lead.conversa.get()).get('donoId')).toBe(ana.uid);
  expect(
    (
      await api(gestor.token, '/contatos/' + lead.contatoId + '/carteira', {
        donoCarteiraId: ana.uid,
      })
    ).status,
  ).toBe(204);
  const segunda = await receber(1, lead.contatoChat);
  expect(await worker.executar(segunda.eventId, agora)).toEqual({
    resultado: 'atribuida',
    uid: ana.uid,
    criterio: 'carteira',
  });
  expect((await segunda.conversa.get()).data()).toMatchObject({
    donoNome: 'Ana',
    donoId: ana.uid,
    estado: 'comAtendente',
  });
  expect((await ana.documento.get()).get('conversasAbertas')).toBe(2);

  const nova = await receber(0);
  expect(await worker.executar(nova.eventId, agora)).toEqual({
    resultado: 'atribuida',
    uid: bruno.uid,
    criterio: 'rodizio',
  });
}, 35_000);

it('considera todas as abas, ignora a presença revogada e preserva a Fila sem Elegível', async () => {
  const { gestor, ana, bruno, receber, habilitar } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  const contato = await receber(0);
  await habilitar(ana, 1);
  await habilitar(bruno);
  await api(gestor.token, '/contatos/' + contato.contatoId + '/carteira', {
    donoCarteiraId: ana.uid,
  });
  await ana.presencia('segunda-aba');
  await ana.presencia('aba-principal', null);

  expect(await worker.executar(contato.eventId, agora)).toEqual({
    resultado: 'atribuida',
    uid: ana.uid,
    criterio: 'carteira',
  });
  await ana.presencia('segunda-aba', null);
  const outro = await receber(1, contato.contatoChat);
  expect(await worker.executar(outro.eventId, agora)).toEqual({
    resultado: 'atribuida',
    uid: bruno.uid,
    criterio: 'rodizio',
  });

  await bruno.documento.update({ revisaoAcesso: 1 });
  const semElegivel = await receber(0);
  expect(await worker.executar(semElegivel.eventId, agora)).toEqual({
    resultado: 'fila',
  });
  expect((await semElegivel.conversa.get()).data()).toMatchObject({
    donoId: null,
    estado: 'aguardandoHumano',
  });

  await ana.presencia('aba-principal');
  const semCapacidade = await receber(0);
  expect(await worker.executar(semCapacidade.eventId, agora)).toEqual({
    resultado: 'fila',
  });
}, 35_000);

it('consome uma única tentativa por Atendimento e preserva quem assumiu manualmente', async () => {
  const { ana, receber, habilitar } = await cenario();
  await habilitar(ana);
  const worker = app.get(ProcessarDistribuicao);
  const primeiro = await receber(0);
  const repetida = await receber(0, primeiro.contatoChat);
  expect(await worker.executar(repetida.eventId, agora)).toEqual({
    resultado: 'ignorada',
  });
  const resposta = await fetch(
    base + '/conversas/' + primeiro.conversa.id + '/assumir',
    {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + ana.token,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ donoId: null, revisao: 0 }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  expect(resposta.status).toBe(204);
  expect(await worker.executar(primeiro.eventId, agora)).toEqual({
    resultado: 'ignorada',
  });
  expect(
    (await primeiro.conversa.get()).get('criterioDistribuicao'),
  ).toBeNull();
  expect((await ana.documento.get()).get('conversasAbertas')).toBe(1);
}, 30_000);

it('o cliente registra somente a própria presença na Empresa do token', async () => {
  const { empresaId, ana, bruno } = await cenario();
  const basePresenca =
    'http://' + process.env.FIREBASE_DATABASE_EMULATOR_HOST + '/presenca/';
  const enviar = (empresa: string, uid: string, revisaoAcesso: number) => {
    const url = new URL(
      basePresenca + empresa + '/' + uid + '/conexao-rest.json',
    );
    url.searchParams.set('ns', 'demo-telos-default-rtdb');
    url.searchParams.set('auth', ana.token);
    return fetch(url, {
      method: 'PUT',
      body: JSON.stringify({ revisaoAcesso }),
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(8_000),
    });
  };

  expect((await enviar(empresaId, ana.uid, 0)).ok).toBe(true);
  expect((await enviar(empresaId, bruno.uid, 0)).ok).toBe(false);
  expect((await enviar('outra-empresa', ana.uid, 0)).ok).toBe(false);
  expect((await enviar(empresaId, ana.uid, 1)).ok).toBe(false);

  const encerrar = (uid: string) => {
    const url = new URL(basePresenca + empresaId + '/' + uid + '.json');
    url.searchParams.set('ns', 'demo-telos-default-rtdb');
    url.searchParams.set('auth', ana.token);
    return fetch(url, { method: 'DELETE', signal: AbortSignal.timeout(8_000) });
  };
  expect((await encerrar(bruno.uid)).ok).toBe(false);
  expect((await encerrar(ana.uid)).ok).toBe(true);
}, 25_000);
