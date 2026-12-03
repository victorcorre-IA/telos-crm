import { z } from 'zod';

const configSchema = z
  .object({
    TELOS_API_HOST: z.string().min(1).optional(),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    FIREBASE_PROJECT_ID: z.string().min(1),
    FIREBASE_DATABASE_URL: z.url({ protocol: /^https$/ }).optional(),
    FIREBASE_DATABASE_EMULATOR_HOST: z.string().min(1).optional(),
    TELOS_TURNOS_IA: z
      .enum(['0', '1'])
      .default('0')
      .transform((valor) => valor === '1'),
    TELOS_IA_LOCAL: z
      .enum(['0', '1'])
      .default('0')
      .transform((valor) => valor === '1'),
    TELOS_VERTEX_MODELO: z
      .string()
      .regex(/^gemini-[a-z0-9.-]+$/)
      .default('gemini-3.5-flash-lite'),
    TELOS_VERTEX_LOCALIZACAO: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .default('global'),
    TELOS_DISTRIBUICAO_DEMO_INTERVALO_MS: z.coerce
      .number()
      .int()
      .min(650)
      .max(60_000)
      .optional(),
    TELOS_DEVOLUCAO_MINUTOS: z.coerce
      .number()
      .int()
      .min(1)
      .max(1_440)
      .default(5),
    TELOS_DEVOLUCAO_DEMO_PRAZO_MS: z.coerce
      .number()
      .int()
      .min(650)
      .max(60_000)
      .optional(),
    TELOS_DISTRIBUICAO_LOCAL: z
      .enum(['1', '0'])
      .optional()
      .transform((value) => value === '1'),
    FIREBASE_WEB_API_KEY: z.string().min(1).optional(),
    FIRESTORE_EMULATOR_HOST: z.string().min(1).optional(),
    FIREBASE_AUTH_EMULATOR_HOST: z.string().min(1).optional(),
    WAHA_API_KEY: z.string().min(1).optional(),
    TELOS_ENVIO_LOCAL: z
      .enum(['1', '0'])
      .optional()
      .transform((value) => value === '1'),
    TELOS_CLOUD_TASKS_QUEUE: z
      .string()
      .regex(/^projects\/[^/]+\/locations\/[^/]+\/queues\/[^/]+$/)
      .optional(),
    TELOS_ENVIOS_URL: z
      .url({ protocol: /^https$/ })
      .transform((value) => new URL(value).origin)
      .optional(),
    TELOS_ENVIOS_SERVICE_ACCOUNT: z.email().optional(),
    WAHA_WEBHOOK_HMAC_KEY: z.string().min(32),
    WEB_ORIGIN: z.url().transform((value) => new URL(value).origin),
  })
  .refine(
    (env) =>
      (env.TELOS_DISTRIBUICAO_DEMO_INTERVALO_MS === undefined &&
        env.TELOS_DEVOLUCAO_DEMO_PRAZO_MS === undefined) ||
      env.FIREBASE_PROJECT_ID === 'demo-telos',
    { path: ['TELOS_DISTRIBUICAO_DEMO_INTERVALO_MS'] },
  )
  .refine(
    (env) =>
      !env.FIREBASE_PROJECT_ID.startsWith('demo-') ||
      (env.FIRESTORE_EMULATOR_HOST &&
        env.FIREBASE_AUTH_EMULATOR_HOST &&
        env.FIREBASE_DATABASE_EMULATOR_HOST),
    {
      message:
        'Um projeto de demonstração exige os emuladores de Auth, Firestore e Realtime Database.',
    },
  )
  .refine(
    (env) =>
      !(
        env.TELOS_ENVIO_LOCAL ||
        env.TELOS_DISTRIBUICAO_LOCAL ||
        env.TELOS_IA_LOCAL
      ) ||
      (env.FIREBASE_PROJECT_ID.startsWith('demo-') &&
        !env.TELOS_CLOUD_TASKS_QUEUE),
    {
      path: ['TELOS_ENVIO_LOCAL'],
    },
  )
  .refine(
    (env) =>
      env.FIREBASE_PROJECT_ID.startsWith('demo-') ||
      Boolean(
        env.TELOS_CLOUD_TASKS_QUEUE &&
        env.TELOS_ENVIOS_URL &&
        env.TELOS_ENVIOS_SERVICE_ACCOUNT &&
        env.WAHA_API_KEY &&
        env.FIREBASE_DATABASE_URL,
      ),
    {
      path: ['TELOS_CLOUD_TASKS_QUEUE'],
    },
  )
  .refine(
    (env) =>
      !env.FIREBASE_PROJECT_ID.startsWith('demo-') ||
      !env.TELOS_CLOUD_TASKS_QUEUE,
    {
      path: ['TELOS_CLOUD_TASKS_QUEUE'],
    },
  );

export function validateConfig(input: unknown) {
  const result = configSchema.safeParse(input);
  if (!result.success) {
    const campos = result.error.issues.map(
      ({ path }) => path.join('.') || 'emuladores',
    );
    throw new Error(`Configuração inválida: ${campos.join(', ')}`);
  }
  const env = result.data;
  if (!env.FIREBASE_AUTH_EMULATOR_HOST && !env.FIREBASE_WEB_API_KEY) {
    throw new Error('Configuração inválida: FIREBASE_WEB_API_KEY');
  }
  return {
    ...env,
    TELOS_DEVOLUCAO_PRAZO_MS:
      env.TELOS_DEVOLUCAO_DEMO_PRAZO_MS ?? env.TELOS_DEVOLUCAO_MINUTOS * 60_000,
    FIREBASE_DATABASE_URL:
      env.FIREBASE_DATABASE_URL ??
      `https://${env.FIREBASE_PROJECT_ID}-default-rtdb.firebaseio.com`,
    FIREBASE_WEB_API_KEY: env.FIREBASE_WEB_API_KEY ?? 'demo-key',
    TELOS_API_HOST:
      env.TELOS_API_HOST ??
      (env.FIREBASE_PROJECT_ID.startsWith('demo-') ? '127.0.0.1' : '0.0.0.0'),
  };
}
