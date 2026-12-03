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
    texto?: string,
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
        ...(texto !== undefined && { body: texto }),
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

async function tarefasDaConversa(conversaId: string) {
  const eventos = await db
    .collection('outbox')
    .where('conversaId', '==', conversaId)
    .get();
  return eventos.docs.flatMap((doc) => {
    const dados = doc.data();
    if (!dados.distribuicaoPendenteEm) return [];
    const hora = z
      .object({ seconds: z.number().int(), nanoseconds: z.number().int() })
      .parse(dados.distribuicaoPendenteEm);
    return [
      {
        id: doc.id,
        em: new Date(hora.seconds * 1_000 + hora.nanoseconds / 1_000_000),
      },
    ];
  });
}

async function proximaTarefa(conversaId: string) {
  const tarefas = await tarefasDaConversa(conversaId);
  expect(tarefas).toHaveLength(1);
  return tarefas[0];
}

it('repete a Distribuição cinco vezes no prazo, avisa o Gestor uma vez e mantém a Conversa na Fila', async () => {
  const { ana, receber } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  const { conversa, eventId } = await receber(0);
  const primeiro = await conversa.get();
  expect(await worker.executar(eventId, agora)).toEqual({ resultado: 'fila' });
  for (let numero = 1; numero <= 5; numero++) {
    const tarefa = await proximaTarefa(conversa.id);
    const venceEm = new Date(agora.getTime() + numero * 60_000);
    expect(tarefa.em).toEqual(venceEm);
    expect(
      await worker.executar(tarefa.id, new Date(venceEm.getTime() - 1)),
    ).toEqual({ resultado: 'ignorada' });
    expect((await conversa.get()).get('semElegivelEm')).toBeFalsy();
    expect(await worker.executar(tarefa.id, venceEm)).toEqual({
      resultado: 'fila',
    });
    expect(await worker.executar(tarefa.id, venceEm)).toEqual({
      resultado: 'ignorada',
    });
  }
  const naFila = await conversa.get();
  expect(naFila.get('semElegivelEm')).toBeTruthy();
  expect(naFila.get('aguardandoDesde')).toEqual(
    primeiro.get('aguardandoDesde'),
  );
  expect(naFila.get('donoId')).toBeNull();
  expect(await tarefasDaConversa(conversa.id)).toHaveLength(0);

  expect((await assumir(ana.token, conversa.id)).status).toBe(204);
  expect((await conversa.get()).get('semElegivelEm')).toBeNull();
}, 30_000);

function assumir(
  token: string,
  conversaId: string,
  donoId: string | null = null,
) {
  return fetch(base + '/conversas/' + conversaId + '/assumir', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ donoId, revisao: 0 }),
    signal: AbortSignal.timeout(8_000),
  });
}

it('retoma a primeira tentativa de Distribuição quando um Atendente entra em Plantão durante a espera', async () => {
  const { ana, receber, habilitar } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  const { conversa, eventId } = await receber(0);
  expect(await worker.executar(eventId, agora)).toEqual({ resultado: 'fila' });
  const nova = await proximaTarefa(conversa.id);
  await habilitar(ana);
  expect(await worker.executar(nova.id, nova.em)).toMatchObject({
    resultado: 'atribuida',
    uid: ana.uid,
  });
  expect((await conversa.get()).get('semElegivelEm')).toBeNull();
}, 25_000);

it('devolve duas vezes por falta de resposta, exclui os antigos Donos da conversa e libera a Capacidade', async () => {
  const { gestor, ana, bruno, receber, habilitar } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  await habilitar(ana, 1);
  await habilitar(bruno, 1);
  const { conversa, contatoId, eventId } = await receber(0);
  expect(
    (
      await api(gestor.token, '/contatos/' + contatoId + '/carteira', {
        donoCarteiraId: ana.uid,
      })
    ).status,
  ).toBe(204);
  expect(await worker.executar(eventId, agora)).toEqual({
    resultado: 'atribuida',
    uid: ana.uid,
    criterio: 'carteira',
  });
  const primeira = await proximaTarefa(conversa.id);
  expect(primeira.em).toEqual(new Date(agora.getTime() + 5 * 60_000));
  expect(await worker.executar(primeira.id, agora)).toEqual({
    resultado: 'ignorada',
  });
  expect(await worker.executar(primeira.id, primeira.em)).toEqual({
    resultado: 'devolvida',
  });
  expect(await worker.executar(primeira.id, primeira.em)).toEqual({
    resultado: 'ignorada',
  });
  expect((await conversa.get()).data()).toMatchObject({
    devolucoes: 1,
    donoId: null,
    estado: 'aguardandoHumano',
  });
  expect((await ana.documento.get()).get('conversasAbertas')).toBe(0);

  const rodizio = await proximaTarefa(conversa.id);
  expect(await worker.executar(rodizio.id, rodizio.em)).toEqual({
    resultado: 'atribuida',
    uid: bruno.uid,
    criterio: 'rodizio',
  });
  await habilitar(gestor, 1);
  const segunda = await proximaTarefa(conversa.id);
  expect(await worker.executar(segunda.id, segunda.em)).toEqual({
    resultado: 'devolvida',
  });
  expect((await bruno.documento.get()).get('conversasAbertas')).toBe(0);
  const ultimo = await proximaTarefa(conversa.id);
  expect(await worker.executar(ultimo.id, ultimo.em)).toEqual({
    resultado: 'atribuida',
    uid: gestor.uid,
    criterio: 'rodizio',
  });
  expect((await conversa.get()).data()).toMatchObject({
    devolucoes: 2,
    donoId: gestor.uid,
  });
  expect(await tarefasDaConversa(conversa.id)).toHaveLength(0);
}, 30_000);

it('uma resposta registrada cancela o prazo e a próxima mensagem do Contato inicia outro', async () => {
  const { ana, receber } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  const { conversa, contatoChat } = await receber(0);
  const inicial = await proximaTarefa(conversa.id);
  expect((await assumir(ana.token, conversa.id)).status).toBe(204);
  expect(await worker.executar(inicial.id, agora)).toEqual({
    resultado: 'ignorada',
  });
  const prazo = await proximaTarefa(conversa.id);
  const resposta = await fetch(
    base + '/conversas/' + conversa.id + '/responder',
    {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + ana.token,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        operacaoId: randomUUID(),
        revisao: 0,
        texto: 'Vou verificar seu pedido.',
      }),
      signal: AbortSignal.timeout(8_000),
    },
  );
  expect(resposta.status).toBe(202);
  expect(await worker.executar(prazo.id, prazo.em)).toEqual({
    resultado: 'ignorada',
  });
  expect((await conversa.get()).get('donoId')).toBe(ana.uid);

  await receber(0, contatoChat);
  const novo = await proximaTarefa(conversa.id);
  expect(await worker.executar(novo.id, novo.em)).toEqual({
    resultado: 'devolvida',
  });
}, 30_000);

it('uma tarefa atrasada da entrada original não substitui o Rodízio iniciado pela Devolução', async () => {
  const { ana, bruno, receber, habilitar } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  await habilitar(ana);
  await habilitar(bruno);
  const { conversa, eventId } = await receber(0);
  expect((await assumir(ana.token, conversa.id)).status).toBe(204);
  const prazo = (await tarefasDaConversa(conversa.id)).find(
    ({ id }) => id !== eventId,
  );
  expect(prazo).toBeDefined();
  expect(await worker.executar(prazo!.id, prazo!.em)).toEqual({
    resultado: 'devolvida',
  });
  expect(await worker.executar(eventId, agora)).toEqual({
    resultado: 'ignorada',
  });
  const rodizio = await proximaTarefa(conversa.id);
  expect(await worker.executar(rodizio.id, agora)).toEqual({
    resultado: 'atribuida',
    uid: bruno.uid,
    criterio: 'rodizio',
  });
}, 25_000);

it('o Opt-out cancela a Devolução de uma Conversa que estava aguardando resposta', async () => {
  const { ana, receber } = await cenario();
  const worker = app.get(ProcessarDistribuicao);
  const { conversa, contatoChat, eventId } = await receber(0);
  expect((await assumir(ana.token, conversa.id)).status).toBe(204);
  expect(await worker.executar(eventId, agora)).toEqual({
    resultado: 'ignorada',
  });
  const prazo = await proximaTarefa(conversa.id);
  await receber(0, contatoChat, 'Não quero mais receber mensagens.');
  expect(await worker.executar(prazo.id, prazo.em)).toEqual({
    resultado: 'ignorada',
  });
  expect((await conversa.get()).get('donoId')).toBe(ana.uid);
  expect(await tarefasDaConversa(conversa.id)).toHaveLength(0);
}, 25_000);
