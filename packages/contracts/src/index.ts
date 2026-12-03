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

export const conversaSchema = atendimentoNaConversaSchema.extend({
  linhaId: documentoIdSchema,
  contatoId: documentoIdSchema,
  contatoNome: z.string().nullable(),
});

export const mensagemRecebidaSchema = z.object({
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
});

export const empresaContaSchema = empresaSchema
  .pick({ nome: true })
  .extend({ id: documentoIdSchema });

export const perfilAtendenteSchema = z.object({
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

export const mensagemSaidaSchema = z.object({
  direcao: z.literal("saida"),
  atendimentoId: documentoIdSchema,
  texto: z.string(),
  enviadaEm: dataSchema,
  estadoEnvio: estadoEnvioSchema,
  uid: documentoIdSchema,
  wahaMensagemId: documentoIdSchema.optional(),
  motivo: z.string().optional(),
});

export const mensagemPainelSchema = z.object({
  id: documentoIdSchema,
  direcao: z.enum(["entrada", "saida"]),
  texto: z.string(),
  enviadaEm: z.iso.datetime(),
  estadoEnvio: estadoEnvioSchema.optional(),
  motivo: z.string().optional(),
});

export const mensagensPainelSchema = z.object({
  mensagens: mensagemPainelSchema.array(),
  proximo: documentoIdSchema.nullable(),
  optOut: z.boolean(),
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
  tipo: z.enum(["conversation.assigned", "contact.opted_out"]),
  eventId: documentoIdSchema,
  traceId: z.uuid(),
  empresaId: documentoIdSchema,
  conversaId: documentoIdSchema,
  contatoId: documentoIdSchema,
  ocorridoEm: dataSchema,
  donoId: documentoIdSchema.optional(),
  revisao: z.number().int().nonnegative().optional(),
});

export type EventoAtendimento = z.infer<typeof eventoAtendimentoSchema>;
