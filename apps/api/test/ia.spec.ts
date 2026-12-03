import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { pedidoTurnoIaSchema, turnoIaRegistroSchema } from '@telos/contracts';
import { configurarHttp } from '../src/http.js';
import {
  MODELO_IA,
  type ModeloIa,
} from '../src/modules/ia/application/modelo-ia.js';
import { ProcessarTurnoIa } from '../src/modules/ia/application/processar-turno-ia.js';

const projeto = 'demo-telos';
const chave = 'chave-local-publica-do-webhook-de-rajada';
const admin = initializeApp({ projectId: projeto }, 'teste-ia');
const db = getFirestore(admin);
const fixture = JSON.parse(
  await readFile(
    new URL('./fixtures/waha-noweb-message.json', import.meta.url),
    'utf8',
  ),
);
const resposta = {
  saida: {
    decisao: 'responder',
    resposta: 'Qual é o número do pedido?',
    resumo: 'O Contato pediu ajuda com a entrega.',
  },
  tokens: { entrada: 43, saida: 12 },
};
const gerar = vi.fn<ModeloIa['gerar']>();

function sinal<T>() {
  let resolver!: (valor: T) => void;
  const promise = new Promise<T>((resolve) => {
    resolver = resolve;
  });
  return { promise, resolve: resolver };
}

let app: NestExpressApplication;
let base: string;
let turno: ProcessarTurnoIa;
beforeAll(async () => {
  process.env.FIREBASE_PROJECT_ID = projeto;
  process.env.WAHA_WEBHOOK_HMAC_KEY = chave;
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3000';
  process.env.TELOS_TURNOS_IA = '1';
  process.env.TELOS_IA_LOCAL = '0';
  const { AppModule } = await import('../src/app.module.js');
  const modulo = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MODELO_IA)
    .useValue({ id: 'modelo-teste', gerar })
    .compile();
  app = modulo.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configurarHttp(app);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  turno = app.get(ProcessarTurnoIa);
});
afterAll(async () => {
  await app?.close();
  await deleteApp(admin);
});
beforeEach(() => {
  gerar.mockReset().mockResolvedValue(resposta);
});

async function cenario(turnosAtivos = true) {
  const empresaId = 'empresa-ia-' + randomUUID();
  const token = randomUUID();
  const hash = (...ids: string[]) =>
    createHash('sha256').update(JSON.stringify(ids)).digest('hex');
  const chat =
    String(BigInt('0x' + randomUUID().replaceAll('-', ''))).slice(0, 15) +
    '@lid';
  const contatoId = hash(empresaId, chat);
  const conversaId = hash('linha', contatoId);
  const empresa = db.doc('empresas/' + empresaId);
  const conversa = empresa.collection('conversas').doc(conversaId);
  const contato = empresa.collection('contatos').doc(contatoId);
  const batch = db.batch();
  batch.create(empresa, {
    nome: 'Empresa de teste',
    fuso: 'America/Sao_Paulo',
    status: 'ativa',
    ia: { turnosAtivos },
  });
  batch.create(empresa.collection('linhas').doc('linha'), {
    nome: 'Linha do pré-atendimento',
    telefone: '0',
    wahaServidor: 'http://127.0.0.1:3004',
    wahaSessao: 'linha',
    status: 'ativa',
  });
  batch.create(
    db.doc('webhooksWaha/' + createHash('sha256').update(token).digest('hex')),
    { empresaId, linhaId: 'linha' },
  );
  await batch.commit();

  async function receber(texto: string, id: string = randomUUID()) {
    const corpo = JSON.stringify({
      ...fixture,
      session: 'linha',
      payload: {
        ...fixture.payload,
        id,
        body: texto,
        from: chat,
        timestamp: Date.now() / 1000,
      },
    });
    const r = await fetch(base + '/webhooks/waha/' + token, {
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
    expect(r.status).toBe(200);
  }

  const eventos = () =>
    db.collection('outbox').where('conversaId', '==', conversaId).get();
  async function pedido() {
    const registros = (await eventos()).docs.filter(
      (doc) => doc.get('tipo') === 'ai.turn.requested',
    );
    expect(registros).toHaveLength(1);
    return pedidoTurnoIaSchema.parse(registros[0].data());
  }
  async function checkpoint(id: string) {
    return turnoIaRegistroSchema.parse(
      (await conversa.collection('turnosIa').doc(id).get()).data(),
    );
  }
  return { conversa, contato, receber, pedido, checkpoint, eventos };
}

it('fecha a Rajada no prazo, deduplica a reentrega e grava um único Turno com registro de entrada, saída e tokens', async () => {
  const c = await cenario();
  await c.receber('Olá, preciso de ajuda.', 'msg-1');
  const primeira = await c.pedido();
  expect(primeira.fechaEm.getTime() - primeira.abertaEm.getTime()).toBe(8_000);
  await c.receber('É sobre meu pedido.', 'msg-2');
  await c.receber('É sobre meu pedido.', 'msg-2');
  const pedido = await c.pedido();
  expect(pedido.eventId).toBe(primeira.eventId);
  expect(pedido.mensagens).toBe(2);
  expect(
    await turno.executar(
      pedido.eventId,
      () => new Date(pedido.fechaEm.getTime() - 1),
    ),
  ).toMatchObject({ tipo: 'aguardar' });
  expect(gerar).not.toHaveBeenCalled();
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ decisao: 'respostaPreparada' });
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ tipo: 'encerrado' });
  expect(gerar).toHaveBeenCalledTimes(1);
  const registro = await c.checkpoint(pedido.eventId);
  expect(registro).toMatchObject({
    envioDaIa: 'desabilitado',
    modelo: 'modelo-teste',
    decisao: 'respostaPreparada',
    entrada: [
      { texto: 'Olá, preciso de ajuda.' },
      { texto: 'É sobre meu pedido.' },
    ],
    tentativas: [
      { decisao: 'aprovada', saida: resposta.saida, tokens: resposta.tokens },
    ],
  });
  expect(registro.tentativas[0].prompt).toContain(
    'Você prepara a primeira resposta',
  );
  expect((await c.conversa.get()).get('turnoIa')).toMatchObject({
    estado: 'respostaPreparada',
    mensagens: 2,
  });
  expect((await c.conversa.collection('mensagens').get()).size).toBe(2);
  expect((await c.eventos()).docs.map((doc) => doc.get('tipo'))).not.toContain(
    'message.send.requested',
  );
}, 25_000);

it('devolve os motivos de veto para reescrever e sinaliza Passagem para humano ao esgotar o limite', async () => {
  gerar.mockResolvedValue({
    saida: { ...resposta.saida, resposta: 'Veja https://exemplo.test.' },
  });
  const c = await cenario();
  await c.receber('Preciso conversar sobre a entrega.');
  const pedido = await c.pedido();
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({
    decisao: 'passagemSinalizada',
    motivo: 'guardrailsEsgotados',
  });
  expect(gerar).toHaveBeenCalledTimes(3);
  const registro = await c.checkpoint(pedido.eventId);
  expect(registro.tentativas.map(({ decisao }) => decisao)).toEqual([
    'veto',
    'veto',
    'veto',
  ]);
  expect(registro.tentativas[1].prompt).toContain('Remova links da resposta.');
  expect(
    (await c.eventos()).docs.filter(
      (doc) => doc.get('tipo') === 'handoff.requested',
    ),
  ).toHaveLength(1);
}, 25_000);

it('aceita a resposta reescrita depois de um veto no JSON', async () => {
  gerar.mockResolvedValueOnce({ saida: { decisao: 'outroFormato' } });
  const c = await cenario();
  await c.receber('Preciso de ajuda.');
  const pedido = await c.pedido();
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ decisao: 'respostaPreparada' });
  const registro = await c.checkpoint(pedido.eventId);
  expect(registro.tentativas.map(({ decisao }) => decisao)).toEqual([
    'veto',
    'aprovada',
  ]);
  expect(registro.tentativas[1].prompt).toContain(
    'Use o formato JSON solicitado.',
  );
  expect(registro.tentativas[0].saidaInvalida).toBe(
    '{"decisao":"outroFormato"}',
  );
}, 25_000);

it('preserva a Fila e sinaliza Passagem para humano se o modelo falhar', async () => {
  gerar.mockRejectedValueOnce(new Error('Indisponível'));
  const c = await cenario();
  await c.receber('Preciso de ajuda.');
  const pedido = await c.pedido();
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ decisao: 'passagemSinalizada', motivo: 'falhaModelo' });
  expect(gerar).toHaveBeenCalledTimes(1);
  expect((await c.conversa.get()).get('estado')).toBe('aguardandoHumano');
  expect(
    (await c.eventos()).docs.filter(
      (doc) => doc.get('tipo') === 'handoff.requested',
    ),
  ).toHaveLength(1);
}, 25_000);

it('reaplica os bloqueios no fechamento e não chama o modelo para um Opt-out', async () => {
  const c = await cenario();
  await c.receber('Não quero mais receber mensagens.');
  const pedido = await c.pedido();
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ decisao: 'ignorado', motivo: 'optOut' });
  expect(await c.checkpoint(pedido.eventId)).toMatchObject({
    decisao: 'ignorado',
    motivo: 'optOut',
    tentativas: [],
  });
  expect(gerar).not.toHaveBeenCalled();
}, 25_000);

it('mantém a Distribuição e a Fila sem agendar Turno quando a Empresa tem a IA desabilitada', async () => {
  const c = await cenario(false);
  await c.receber('Preciso de ajuda.');
  expect((await c.eventos()).docs.map((doc) => doc.get('tipo'))).toEqual([
    'message.received',
  ]);
  expect((await c.conversa.get()).get('estado')).toBe('aguardandoHumano');
  expect(gerar).not.toHaveBeenCalled();
}, 25_000);

it('recupera uma reserva vencida e descarta a resposta tardia do modelo', async () => {
  const c = await cenario();
  await c.receber('Preciso de ajuda.');
  const pedido = await c.pedido();
  const iniciada = sinal<void>();
  const libere = sinal<typeof resposta>();
  gerar.mockImplementationOnce(() => {
    iniciada.resolve();
    return libere.promise;
  });
  const primeira = turno.executar(pedido.eventId, () => pedido.fechaEm);
  try {
    await Promise.race([
      iniciada.promise,
      primeira.then(() => {
        throw new Error('O modelo não iniciou.');
      }),
    ]);
    expect(
      await turno.executar(pedido.eventId, () => pedido.fechaEm),
    ).toMatchObject({ tipo: 'aguardar' });
    const noPrazoDaReserva = () => new Date(pedido.fechaEm.getTime() + 60_001);
    expect(
      await turno.executar(pedido.eventId, noPrazoDaReserva),
    ).toMatchObject({
      decisao: 'passagemSinalizada',
      motivo: 'turnoInterrompido',
    });
  } finally {
    libere.resolve(resposta);
    await primeira;
  }
  expect(gerar).toHaveBeenCalledTimes(1);
  expect(await c.checkpoint(pedido.eventId)).toMatchObject({
    decisao: 'passagemSinalizada',
    motivo: 'turnoInterrompido',
  });
}, 25_000);

it('registra a decisão do modelo quando ele pede Passagem para humano', async () => {
  gerar.mockResolvedValueOnce({
    saida: {
      decisao: 'passagemParaHumano',
      resposta: '',
      resumo: 'O Contato pediu o cancelamento do pedido.',
    },
  });
  const c = await cenario();
  await c.receber('Quero cancelar meu pedido.');
  const pedido = await c.pedido();
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ decisao: 'passagemSinalizada', motivo: 'modelo' });
  expect((await c.checkpoint(pedido.eventId)).resumo).toBe(
    'O Contato pediu o cancelamento do pedido.',
  );
  expect(
    (await c.eventos()).docs.filter(
      (doc) => doc.get('tipo') === 'handoff.requested',
    ),
  ).toHaveLength(1);
}, 25_000);

it('revalida as Travas do bot ao receber a saída do modelo', async () => {
  const c = await cenario();
  await c.receber('Preciso de ajuda.');
  const pedido = await c.pedido();
  gerar.mockImplementationOnce(async () => {
    await c.contato.update({ forcaHumano: true });
    return resposta;
  });
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ decisao: 'ignorado', motivo: 'forcaHumano' });
  expect((await c.conversa.get()).get('turnoIa')).toMatchObject({
    estado: 'ignorado',
  });
  expect(
    (await c.eventos()).docs.filter(
      (doc) => doc.get('tipo') === 'handoff.requested',
    ),
  ).toHaveLength(0);
}, 25_000);
