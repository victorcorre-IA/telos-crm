import { z } from "zod";

export const documentoIdSchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[^/]+$/)
  .refine((id) => id !== "." && id !== ".." && !/^__.*__$/.test(id));

const dataSchema = z
  .union([
    z.date(),
    z
      .object({
        seconds: z.number().int(),
        nanoseconds: z.number().int().min(0).max(999_999_999),
      })
      .transform(
        ({ seconds, nanoseconds }) =>
          new Date(seconds * 1_000 + nanoseconds / 1_000_000),
      ),
  ])
  .pipe(z.date());

export const wahaMensagemSchema = z.looseObject({
  event: z.literal("message"),
  engine: z.literal("NOWEB"),
  session: z.string().min(1),
  payload: z.looseObject({
    id: documentoIdSchema,
    timestamp: z.number().positive().max(253_402_300_799),
    from: z.string().min(1).max(256),
    fromMe: z.boolean(),
    hasMedia: z.boolean(),
    body: z.string().max(65_536).nullish(),
    _data: z.looseObject({ pushName: z.string().max(512).nullish() }).nullish(),
  }),
});

export const claimsFirebaseSchema = z.discriminatedUnion("papel", [
  z.object({
    papel: z.enum(["gestor", "atendente"]),
    empresaId: documentoIdSchema,
    trocarSenha: z.boolean(),
    revisaoAcesso: z.number().int().nonnegative().optional(),
  }),
  z.object({
    papel: z.literal("equipeTelos"),
    trocarSenha: z.boolean(),
  }),
]);

export const webhookWahaSchema = z.object({
  empresaId: documentoIdSchema,
  linhaId: documentoIdSchema,
});

export const linhaSchema = z.object({
  nome: z.string(),
  telefone: z.string(),
  wahaServidor: z.url({ protocol: /^https?$/ }),
  wahaSessao: z.string().min(1),
  status: z.string(),
  proximoEnvioEm: dataSchema.optional(),
  envioEmCurso: z
    .object({ eventId: documentoIdSchema, ate: dataSchema })
    .optional(),
});

export const contatoSchema = z.object({
  nome: z.string().nullable(),
  telefone: z.string().nullable(),
  whatsappIds: z.array(z.string()),
  donoCarteiraId: documentoIdSchema.nullable(),
  origemLinhaId: documentoIdSchema,
  optOut: z.boolean(),
  forcaHumano: z.boolean(),
  bloqueado: z.boolean().optional(),
});

const ultimaMensagemSchema = z.object({
  mensagemId: documentoIdSchema,
  texto: z.string(),
  enviadaEm: dataSchema,
});

export const atendimentoNaConversaSchema = z.object({
  estado: z.enum([
    "iaAtendendo",
    "aguardandoHumano",
    "comAtendente",
    "encerrada",
  ]),
  donoId: documentoIdSchema.nullable(),
  revisao: z.number().int().nonnegative(),
  atendimentoAtualId: documentoIdSchema,
  ultimaMensagem: ultimaMensagemSchema,
  naoLidas: z.number().int().nonnegative(),
  aguardandoDesde: dataSchema.nullable(),
});

export const criterioDistribuicaoSchema = z.enum(["carteira", "rodizio"]);

export const turnoIaResumoSchema = z.object({
  rajadaId: documentoIdSchema,
  mensagens: z.number().int().positive(),
  estado: z.enum([
    "rajadaAberta",
    "processando",
    "respostaPreparada",
    "respostaEnfileirada",
    "passagemSinalizada",
    "ignorado",
  ]),
});

export const conversaSchema = atendimentoNaConversaSchema.extend({
  turnoIa: turnoIaResumoSchema.nullable().optional(),
  silenciadaAte: dataSchema.nullable().optional(),
  passagemPendenteId: documentoIdSchema.nullable().optional(),
  passagemId: documentoIdSchema.nullable().optional(),
  geracaoBotId: documentoIdSchema.optional(),
  donoNome: z.string().nullable().optional(),
  criterioDistribuicao: criterioDistribuicaoSchema.nullable().optional(),
  distribuicaoSolicitadaNaRevisao: z.number().int().nonnegative().optional(),
  distribuicaoPedidoId: documentoIdSchema.nullable().optional(),
  semElegivelEm: dataSchema.nullable().optional(),
  devolucaoPendenteId: documentoIdSchema.nullable().optional(),
  devolucoes: z.number().int().min(0).max(2).optional(),
  exclusoesRodizio: z
    .array(z.object({ uid: documentoIdSchema, ate: dataSchema }))
    .max(2)
    .optional(),
  linhaId: documentoIdSchema,
  contatoId: documentoIdSchema,
  contatoNome: z.string().nullable(),
});

export const mensagemRecebidaSchema = z.object({
  rajadaId: documentoIdSchema.optional(),
  atendimentoId: documentoIdSchema,
  texto: z.string(),
  enviadaEm: dataSchema,
  recebidaEm: dataSchema,
  bruta: z.string(),
});

export const mensagemRecebidaEventoSchema = z.object({
  tipo: z.literal("message.received"),
  eventId: documentoIdSchema,
  traceId: z.uuid(),
  empresaId: documentoIdSchema,
  linhaId: documentoIdSchema,
  contatoId: documentoIdSchema,
  conversaId: documentoIdSchema,
  mensagemId: documentoIdSchema,
  revisao: z.number().int().nonnegative(),
  ocorridoEm: dataSchema,
  distribuicaoPendenteEm: dataSchema.optional(),
});

export type WahaMensagem = z.infer<typeof wahaMensagemSchema>;
export type ClaimsFirebase = z.infer<typeof claimsFirebaseSchema>;
export type WebhookWaha = z.infer<typeof webhookWahaSchema>;
export type Contato = z.infer<typeof contatoSchema>;
export type Conversa = z.infer<typeof conversaSchema>;
export type AtendimentoNaConversa = z.infer<typeof atendimentoNaConversaSchema>;
export type MensagemRecebida = z.infer<typeof mensagemRecebidaSchema>;
export type MensagemRecebidaEvento = z.infer<
  typeof mensagemRecebidaEventoSchema
>;

const nomeContaSchema = z.string().trim().min(1).max(160);
const emailContaSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());
const senhaNovaSchema = z.string().min(8).max(128);

export const papelAtendenteSchema = z.enum(["gestor", "atendente"]);

export const criarAtendenteSchema = z.strictObject({
  nome: nomeContaSchema,
  email: emailContaSchema,
  senhaProvisoria: senhaNovaSchema,
});

export const criarEmpresaSchema = z.strictObject({
  nome: nomeContaSchema,
  gestor: criarAtendenteSchema,
});

export const trocarSenhaProvisoriaSchema = z
  .strictObject({
    senhaAtual: z.string().min(1).max(128),
    novaSenha: senhaNovaSchema,
  })
  .refine(({ senhaAtual, novaSenha }) => senhaAtual !== novaSenha, {
    message: "Escolha uma senha diferente da Senha provisória.",
    path: ["novaSenha"],
  });

export const mudarPapelSchema = z.strictObject({ papel: papelAtendenteSchema });

export const empresaSchema = z.object({
  nome: nomeContaSchema,
  fuso: z.string(),
  status: z.string(),
  ia: z
    .object({
      turnosAtivos: z.boolean().optional(),
      enviosAtivos: z.boolean().optional(),
    })
    .optional(),
});

export const empresaContaSchema = empresaSchema
  .pick({ nome: true })
  .extend({ id: documentoIdSchema });

const horaJornadaSchema = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/);

export const jornadaSchema = z
  .array(
    z
      .strictObject({
        dia: z.number().int().min(1).max(7),
        inicio: horaJornadaSchema,
        fim: horaJornadaSchema,
      })
      .refine(({ inicio, fim }) => inicio !== fim),
  )
  .max(7)
  .refine(
    (periodos) =>
      new Set(periodos.map(({ dia }) => dia)).size === periodos.length,
  );

export const configurarAtendenteSchema = z.strictObject({
  jornada: jornadaSchema,
  capacidade: z.number().int().positive(),
});

export const plantaoSchema = z.strictObject({ plantao: z.boolean() });

export const perfilAtendenteSchema = z.object({
  capacidade: configurarAtendenteSchema.shape.capacidade.default(5),
  jornada: jornadaSchema.default([]),
  plantao: z.boolean().default(false),
  ultimaAtribuicaoEm: dataSchema.nullable().default(null),
  nome: nomeContaSchema,
  email: emailContaSchema,
  papel: papelAtendenteSchema,
  ativo: z.boolean(),
  conversasAbertas: z.number().int().nonnegative().default(0),
  primeiroAcessoEm: dataSchema.nullable(),
  trocaSenhaAte: dataSchema.optional(),
  revisaoAcesso: z.number().int().nonnegative().default(0),
});

export const membroEquipeTelosSchema = z.object({
  nome: nomeContaSchema,
  email: emailContaSchema,
  ativo: z.boolean(),
});

export const atendenteContaSchema = perfilAtendenteSchema
  .pick({
    nome: true,
    email: true,
    papel: true,
    ativo: true,
  })
  .extend({ uid: documentoIdSchema, trocarSenha: z.boolean() });

export const empresaCriadaSchema = z.object({
  empresaId: documentoIdSchema,
  gestor: atendenteContaSchema,
});

export type CriarEmpresa = z.infer<typeof criarEmpresaSchema>;
export type CriarAtendente = z.infer<typeof criarAtendenteSchema>;
export type TrocarSenhaProvisoria = z.infer<typeof trocarSenhaProvisoriaSchema>;
export type PapelAtendente = z.infer<typeof papelAtendenteSchema>;
export type PerfilAtendente = z.infer<typeof perfilAtendenteSchema>;
export type AtendenteConta = z.infer<typeof atendenteContaSchema>;

export const erroApiSchema = z.object({
  codigo: z.string().optional(),
  message: z.string().optional(),
});

export const assumirConversaSchema = z.strictObject({
  donoId: documentoIdSchema.nullable(),
  revisao: z.number().int().nonnegative(),
});

export const responderConversaSchema = z.strictObject({
  operacaoId: z.uuid(),
  revisao: z.number().int().nonnegative(),
  texto: z.string().trim().min(1).max(4096),
});

export const estadoEnvioSchema = z.enum([
  "pendente",
  "enviando",
  "enviada",
  "bloqueada",
  "incerta",
  "falhou",
]);

const mensagemSaidaBaseSchema = z.object({
  direcao: z.literal("saida"),
  atendimentoId: documentoIdSchema,
  texto: z.string(),
  enviadaEm: dataSchema,
  estadoEnvio: estadoEnvioSchema,
  wahaMensagemId: documentoIdSchema.optional(),
  motivo: z.string().optional(),
});

const origemAutomaticaSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("ia"), turnoIaId: documentoIdSchema }),
  z.object({
    tipo: z.literal("passagemParaHumano"),
    passagemId: documentoIdSchema,
  }),
]);

export const mensagemSaidaSchema = z.union([
  mensagemSaidaBaseSchema.extend({
    uid: documentoIdSchema,
    origemAutomatica: z.undefined().optional(),
  }),
  mensagemSaidaBaseSchema.extend({
    uid: z.undefined().optional(),
    origemAutomatica: origemAutomaticaSchema,
  }),
]);

export const mensagemPainelSchema = z.object({
  id: documentoIdSchema,
  direcao: z.enum(["entrada", "saida"]),
  texto: z.string(),
  enviadaEm: z.iso.datetime(),
  estadoEnvio: estadoEnvioSchema.optional(),
  motivo: z.string().optional(),
  origemAutomatica: z.enum(["ia", "passagemParaHumano"]).optional(),
});

export const briefingDaPassagemSchema = z.object({
  passagemId: documentoIdSchema,
  ocorridaEm: dataSchema,
  motivo: z.enum([
    "modelo",
    "falhaModelo",
    "guardrailsEsgotados",
    "turnoInterrompido",
    "semTexto",
    "optOutAmbiguo",
    "optOutInequivoco",
  ]),
  falaDoContato: z
    .array(
      z.object({
        mensagemId: documentoIdSchema,
        texto: z.string().max(2000),
        recortada: z.boolean(),
      }),
    )
    .max(8),
  leituraIa: z.string().max(600).nullable(),
});

export const mensagensPainelSchema = z.object({
  mensagens: mensagemPainelSchema.array(),
  proximo: documentoIdSchema.nullable(),
  optOut: z.boolean(),
  briefingDaPassagem: briefingDaPassagemSchema
    .extend({ ocorridaEm: z.iso.datetime() })
    .nullable()
    .optional(),
  podeDevolverAoBot: z.boolean().optional(),
});

export const respostaEnfileiradaSchema = z.object({
  mensagemId: documentoIdSchema,
});

export const envioEventoSchema = z.object({
  tipo: z.literal("message.send.requested"),
  eventId: documentoIdSchema,
  traceId: z.uuid(),
  empresaId: documentoIdSchema,
  linhaId: documentoIdSchema,
  linhaChave: documentoIdSchema,
  conversaId: documentoIdSchema,
  mensagemId: documentoIdSchema,
  revisao: z.number().int().nonnegative(),
  ocorridoEm: dataSchema,
  disponivelEm: dataSchema,
  concluidoEm: z.literal(null),
});

export type AssumirConversa = z.infer<typeof assumirConversaSchema>;
export type ResponderConversa = z.infer<typeof responderConversaSchema>;
export type MensagemSaida = z.infer<typeof mensagemSaidaSchema>;
export type MensagemPainel = z.infer<typeof mensagemPainelSchema>;
export type EnvioEvento = z.infer<typeof envioEventoSchema>;

export const eventoAtendimentoSchema = z.object({
  tipo: z.enum([
    "conversation.assigned",
    "contact.opted_out",
    "distribution.no_eligible",
    "handoff.requested",
  ]),
  eventId: documentoIdSchema,
  traceId: z.uuid(),
  empresaId: documentoIdSchema,
  conversaId: documentoIdSchema,
  contatoId: documentoIdSchema,
  ocorridoEm: dataSchema,
  donoId: documentoIdSchema.optional(),
  revisao: z.number().int().nonnegative().optional(),
  turnoIaId: documentoIdSchema.optional(),
  motivoIa: z.string().optional(),
});

export type EventoAtendimento = z.infer<typeof eventoAtendimentoSchema>;

const pedidoBaseSchema = eventoAtendimentoSchema
  .omit({ tipo: true, donoId: true })
  .extend({
    revisao: z.number().int().nonnegative(),
    distribuicaoPendenteEm: dataSchema,
    tentativa: z.number().int().min(0).max(5).default(0),
    somenteRodizio: z.boolean().default(false),
    pedidoId: documentoIdSchema.optional(),
  });

export const novaTentativaDistribuicaoSchema = pedidoBaseSchema.extend({
  tipo: z.literal("distribution.retry.requested"),
});

export const pedidoDistribuicaoSchema = z.discriminatedUnion("tipo", [
  mensagemRecebidaEventoSchema.extend(pedidoBaseSchema.shape),
  novaTentativaDistribuicaoSchema,
  pedidoBaseSchema.extend({ tipo: z.literal("conversation.returned") }),
  pedidoBaseSchema.extend({
    tipo: z.literal("handoff.distribution.requested"),
  }),
]);

const pedidoDevolucaoSchema = pedidoBaseSchema
  .omit({ tentativa: true, somenteRodizio: true })
  .extend({
    tipo: z.literal("distribution.return.requested"),
    donoId: documentoIdSchema,
  });

export const tarefaDistribuicaoSchema = z.discriminatedUnion("tipo", [
  pedidoDistribuicaoSchema,
  pedidoDevolucaoSchema,
]);

export const resultadoDistribuicaoSchema = z.discriminatedUnion("resultado", [
  z.object({
    resultado: z.literal("atribuida"),
    uid: documentoIdSchema,
    criterio: criterioDistribuicaoSchema,
  }),
  z.object({ resultado: z.enum(["fila", "ignorada", "devolvida"]) }),
]);

export const alterarCarteiraSchema = z.strictObject({
  donoCarteiraId: documentoIdSchema.nullable(),
});

export const contatoCarteiraSchema = contatoSchema
  .pick({
    nome: true,
    telefone: true,
    donoCarteiraId: true,
  })
  .extend({ id: documentoIdSchema });

export const paginaCarteiraSchema = z.object({
  contatos: contatoCarteiraSchema.array(),
  proximo: documentoIdSchema.nullable(),
});

export const atendenteDistribuicaoSchema = perfilAtendenteSchema
  .pick({
    nome: true,
    ativo: true,
    plantao: true,
    jornada: true,
    capacidade: true,
    conversasAbertas: true,
  })
  .extend({ uid: documentoIdSchema, online: z.boolean() });

export const conexaoPresencaSchema = z.object({
  revisaoAcesso: z.number().int().nonnegative(),
});

export type ConfigurarAtendente = z.infer<typeof configurarAtendenteSchema>;
export type Jornada = z.infer<typeof jornadaSchema>;
export type PedidoDistribuicao = z.infer<typeof pedidoDistribuicaoSchema>;
export type PedidoDevolucao = z.infer<typeof pedidoDevolucaoSchema>;
export type TarefaDistribuicao = z.infer<typeof tarefaDistribuicaoSchema>;
export type ResultadoDistribuicao = z.infer<typeof resultadoDistribuicaoSchema>;

export const rajadaSchema = z.object({
  eventId: documentoIdSchema,
  revisao: z.number().int().nonnegative(),
  abertaEm: dataSchema,
  fechaEm: dataSchema,
  mensagens: z.number().int().positive(),
  geracaoBotId: documentoIdSchema.optional(),
});
export const pedidoTurnoIaSchema = rajadaSchema.extend({
  tipo: z.literal("ai.turn.requested"),
  traceId: z.uuid(),
  empresaId: documentoIdSchema,
  conversaId: documentoIdSchema,
  contatoId: documentoIdSchema,
  ocorridoEm: dataSchema,
  iaDisponivelEm: dataSchema,
});
export const mensagemContextoIaSchema = z.object({
  papel: z.enum(["contato", "atendente"]),
  texto: z.string().max(1200),
});
export const pedidoPassagemSchema = eventoAtendimentoSchema
  .omit({ tipo: true, revisao: true, motivoIa: true })
  .extend({
    tipo: z.literal("handoff.requested"),
    revisao: z.number().int().nonnegative(),
    iaDisponivelEm: dataSchema,
    mensagemId: documentoIdSchema.optional(),
    motivo: briefingDaPassagemSchema.shape.motivo,
    leituraIa: briefingDaPassagemSchema.shape.leituraIa,
  });
export const tarefaIaSchema = z.discriminatedUnion("tipo", [
  pedidoTurnoIaSchema,
  pedidoPassagemSchema,
]);
export const saidaModeloIaSchema = z.object({
  decisao: z.enum(["responder", "passagemParaHumano"]),
  resposta: z.string().trim().max(1200),
  resumo: z.string().trim().min(1).max(600),
});
export const tokensIaSchema = z.object({
  entrada: z.number().int().nonnegative().optional(),
  saida: z.number().int().nonnegative().optional(),
});
export const tentativaTurnoIaSchema = z.object({
  prompt: z.string(),
  saida: saidaModeloIaSchema.nullable(),
  saidaInvalida: z.string().max(1600).optional(),
  decisao: z.enum(["aprovada", "passagemParaHumano", "veto", "falhaModelo"]),
  motivo: z.string().optional(),
  tokens: tokensIaSchema.optional(),
});
export const turnoIaRegistroSchema = z.object({
  rajadaId: documentoIdSchema,
  empresaId: documentoIdSchema,
  conversaId: documentoIdSchema,
  revisao: z.number().int().nonnegative(),
  traceId: z.uuid(),
  estado: z.enum(["processando", "concluido"]),
  iniciadoEm: dataSchema,
  concluidoEm: dataSchema.optional(),
  expiraEm: dataSchema,
  modelo: z.string().optional(),
  entrada: z.array(mensagemContextoIaSchema).optional(),
  tentativas: z.array(tentativaTurnoIaSchema).max(3),
  decisao: z
    .enum([
      "respostaPreparada",
      "respostaEnfileirada",
      "passagemSinalizada",
      "ignorado",
    ])
    .optional(),
  motivo: z.string().optional(),
  resumo: z.string().optional(),
  envioDaIa: z.enum(["desabilitado", "enfileirado"]),
});

export type Rajada = z.infer<typeof rajadaSchema>;
export type PedidoTurnoIa = z.infer<typeof pedidoTurnoIaSchema>;
export type PedidoPassagem = z.infer<typeof pedidoPassagemSchema>;
export type TarefaIa = z.infer<typeof tarefaIaSchema>;
export type BriefingDaPassagem = z.infer<typeof briefingDaPassagemSchema>;
export type MensagemContextoIa = z.infer<typeof mensagemContextoIaSchema>;
export type SaidaModeloIa = z.infer<typeof saidaModeloIaSchema>;
export type TokensIa = z.infer<typeof tokensIaSchema>;
export type TentativaTurnoIa = z.infer<typeof tentativaTurnoIaSchema>;
export type TurnoIaRegistro = z.infer<typeof turnoIaRegistroSchema>;
export type TurnoIaResumo = z.infer<typeof turnoIaResumoSchema>;
