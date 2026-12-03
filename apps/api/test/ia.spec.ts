import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import {
  briefingDaPassagemSchema,
  pedidoPassagemSchema,
  pedidoTurnoIaSchema,
  turnoIaRegistroSchema,
} from '@telos/contracts';
import { configurarHttp } from '../src/http.js';
import {
  MODELO_IA,
  type ModeloIa,
} from '../src/modules/ia/application/modelo-ia.js';
import { ProcessarTurnoIa } from '../src/modules/ia/application/processar-turno-ia.js';
import { ProcessarPassagem } from '../src/modules/ia/application/processar-passagem.js';
import { ProcessarEnvio } from '../src/modules/conversas/application/processar-envio.js';
import { WahaEnvioClient } from '../src/modules/canais/index.js';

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
const enviarTexto = vi.fn<WahaEnvioClient['enviarTexto']>();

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
let passagem: ProcessarPassagem;
let envio: ProcessarEnvio;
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
    .overrideProvider(WahaEnvioClient)
    .useValue({ enviarTexto })
    .compile();
  app = modulo.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configurarHttp(app);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  turno = app.get(ProcessarTurnoIa);
  passagem = app.get(ProcessarPassagem);
  envio = app.get(ProcessarEnvio);
});
afterAll(async () => {
  await app?.close();
  await deleteApp(admin);
});
beforeEach(() => {
  gerar.mockReset().mockResolvedValue(resposta);
  enviarTexto
    .mockReset()
    .mockResolvedValue({ estado: 'enviada', wahaMensagemId: 'wa-teste' });
});

async function cenario(turnosAtivos = true, enviosAtivos = false) {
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
    ia: { turnosAtivos, enviosAtivos },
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
      (doc) =>
        doc.get('tipo') === 'ai.turn.requested' && doc.get('iaDisponivelEm'),
    );
    expect(registros).toHaveLength(1);
    return pedidoTurnoIaSchema.parse(registros[0].data());
  }
  async function checkpoint(id: string) {
    return turnoIaRegistroSchema.parse(
      (await conversa.collection('turnosIa').doc(id).get()).data(),
    );
  }
  async function pedidoPassagem() {
    const doc = (await eventos()).docs.find(
      (item) => item.get('tipo') === 'handoff.requested',
    );
    return pedidoPassagemSchema.parse(doc?.data());
  }
  async function briefing() {
    const atendimento = (await conversa.get()).get(
      'atendimentoAtualId',
    ) as string;
    const doc = await conversa
      .collection('atendimentos')
      .doc(atendimento)
      .get();
    return briefingDaPassagemSchema.parse(doc.get('briefingDaPassagem'));
  }
  async function gestor() {
    const auth = getAuth(admin);
    const email = randomUUID() + '@telos.example';
    const password = 'senha-teste-gestor-123';
    const conta = await auth.createUser({ email, password });
    await auth.setCustomUserClaims(conta.uid, {
      empresaId,
      papel: 'gestor',
      trocarSenha: false,
    });
    const perfil = empresa.collection('atendentes').doc(conta.uid);
    await perfil.create({
      nome: 'Gestora de teste',
      email,
      papel: 'gestor',
      ativo: true,
      primeiroAcessoEm: new Date(),
      conversasAbertas: 0,
    });
    const r = await fetch(
      'http://' +
        process.env.FIREBASE_AUTH_EMULATOR_HOST +
        '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
        signal: AbortSignal.timeout(8_000),
      },
    );
    expect(r.ok).toBe(true);
    const { idToken } = (await r.json()) as { idToken: string };
    return {
      uid: conta.uid,
      perfil,
      atuar: (acao: string, donoId: string | null) =>
        fetch(base + '/conversas/' + conversa.id + '/' + acao, {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + idToken,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ donoId, revisao: 0 }),
          signal: AbortSignal.timeout(10_000),
        }),
    };
  }
  return {
    conversa,
    contato,
    receber,
    pedido,
    checkpoint,
    eventos,
    pedidoPassagem,
    briefing,
    gestor,
  };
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
  const encaminhar = await c.pedidoPassagem();
  await passagem.executar(encaminhar.eventId, encaminhar.iaDisponivelEm);
  expect(await c.briefing()).toMatchObject({
    motivo: 'guardrailsEsgotados',
    falaDoContato: [{ texto: 'Preciso conversar sobre a entrega.' }],
    leituraIa: null,
  });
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
  const encaminhar = await c.pedidoPassagem();
  await passagem.executar(encaminhar.eventId, encaminhar.iaDisponivelEm);
  expect(await c.briefing()).toMatchObject({
    motivo: 'falhaModelo',
    falaDoContato: [{ texto: 'Preciso de ajuda.' }],
  });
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

function duranteJanelaDeEnvio() {
  const agora = new Date(Date.now() + 24 * 60 * 60_000);
  agora.setUTCHours(15, 0, 0, 0);
  return agora;
}

it('o Opt-out ambíguo com IA desligada avisa uma vez, entrega o Briefing literal e preserva o tempo na Fila', async () => {
  const c = await cenario(false);
  const fala = 'Por enquanto, prefiro que não me mandem mensagens.';
  await c.receber(fala, 'ambigua-1');
  await c.receber(fala, 'ambigua-1');
  const pedido = await c.pedidoPassagem();
  const aguardando = (await c.conversa.get()).get('aguardandoDesde');
  const resultado = await passagem.executar(pedido.eventId);
  expect(resultado?.distribuicao?.tipo).toBe('handoff.distribution.requested');
  expect(await passagem.executar(pedido.eventId)).toBeNull();
  const briefing = await c.briefing();
  expect(briefing).toMatchObject({
    motivo: 'optOutAmbiguo',
    falaDoContato: [{ texto: fala }],
    leituraIa: null,
  });
  const conversa = await c.conversa.get();
  expect(conversa.get('donoId')).toBeNull();
  expect(conversa.get('estado')).toBe('aguardandoHumano');
  expect(conversa.get('silenciadaAte')).toBeTruthy();
  expect((await c.contato.get()).data()).toMatchObject({
    forcaHumano: true,
    optOut: false,
  });
  expect(gerar).not.toHaveBeenCalled();

  expect(resultado?.aviso).toBeTruthy();
  await envio.executar(resultado!.aviso!.eventId, duranteJanelaDeEnvio());
  expect(enviarTexto).toHaveBeenCalledOnce();
  expect(enviarTexto.mock.calls[0][2]).toContain('encaminhar seu atendimento');
  expect((await c.conversa.get()).get('aguardandoDesde')).toEqual(aguardando);
  await c.receber(fala, 'ambigua-2');
  const pendentes = (await c.eventos()).docs.filter(
    (doc) =>
      doc.get('tipo') === 'handoff.requested' && doc.get('iaDisponivelEm'),
  );
  expect(pendentes).toHaveLength(1);
  expect((await passagem.executar(pendentes[0].id))?.aviso).toBeNull();
}, 25_000);

it('revalida o Opt-out inequívoco antes de enviar um aviso já enfileirado', async () => {
  const c = await cenario(false);
  await c.receber('Não quero mais receber mensagens de propaganda.');
  const pedido = await c.pedidoPassagem();
  const resultado = await passagem.executar(pedido.eventId);
  expect(resultado?.aviso).toBeTruthy();
  await c.receber('Não quero mais receber mensagens.');
  await envio.executar(resultado!.aviso!.eventId, duranteJanelaDeEnvio());
  expect(enviarTexto).not.toHaveBeenCalled();
  const aviso = await c.conversa
    .collection('mensagens')
    .doc(resultado!.aviso!.mensagemId)
    .get();
  expect(aviso.get('estadoEnvio')).toBe('bloqueada');
  expect((await c.contato.get()).get('optOut')).toBe(true);
}, 25_000);

it('com envio ativado, um Turno aprovado usa a fila de envio compartilhada', async () => {
  const c = await cenario(true, true);
  await c.receber('Onde está o meu pedido?');
  expect((await c.conversa.get()).get('estado')).toBe('iaAtendendo');
  const pedido = await c.pedido();
  expect(
    await turno.executar(pedido.eventId, () => pedido.fechaEm),
  ).toMatchObject({ decisao: 'respostaEnfileirada' });
  const fila = (await c.eventos()).docs.filter(
    (doc) => doc.get('tipo') === 'message.send.requested',
  );
  expect(fila).toHaveLength(1);
  await envio.executar(fila[0].id, duranteJanelaDeEnvio());
  await envio.executar(fila[0].id, duranteJanelaDeEnvio());
  expect(enviarTexto).toHaveBeenCalledOnce();
  expect(enviarTexto.mock.calls[0][2]).toBe(resposta.saida.resposta);
  expect((await c.checkpoint(pedido.eventId)).envioDaIa).toBe('enfileirado');
}, 25_000);

it('Devolver ao bot libera as três Travas, a Capacidade e cancela o aviso da Passagem anterior', async () => {
  const c = await cenario(true, true);
  const gestor = await c.gestor();
  await c.receber('Preciso conferir meu pedido.');
  const turnoAnterior = await c.pedido();
  await c.receber('Não quero mais receber mensagens de divulgação.');
  const pedido = await c.pedidoPassagem();
  const resultado = await passagem.executar(pedido.eventId);
  expect((await gestor.atuar('assumir', null)).status).toBe(204);
  expect((await gestor.perfil.get()).get('conversasAbertas')).toBe(1);
  expect((await gestor.atuar('devolver-ao-bot', gestor.uid)).status).toBe(204);
  expect((await c.conversa.get()).data()).toMatchObject({
    donoId: null,
    silenciadaAte: null,
    estado: 'iaAtendendo',
  });
  expect((await c.contato.get()).get('forcaHumano')).toBe(false);
  expect((await gestor.perfil.get()).get('conversasAbertas')).toBe(0);
  await envio.executar(resultado!.aviso!.eventId, duranteJanelaDeEnvio());
  expect(enviarTexto).not.toHaveBeenCalled();
  expect(
    await turno.executar(turnoAnterior.eventId, () => turnoAnterior.fechaEm),
  ).toMatchObject({
    decisao: 'ignorado',
    motivo: 'botReativado',
  });
  await c.receber('Quero saber da entrega do pedido.');
  const novo = await c.pedido();
  expect(await turno.executar(novo.eventId, () => novo.fechaEm)).toMatchObject({
    decisao: 'respostaEnfileirada',
  });
}, 25_000);
