import { z } from 'zod';

const configSchema = z
  .object({
    TELOS_API_HOST: z.string().min(1).optional(),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    FIREBASE_PROJECT_ID: z.string().min(1),
    FIREBASE_WEB_API_KEY: z.string().min(1).optional(),
    FIRESTORE_EMULATOR_HOST: z.string().min(1).optional(),
    FIREBASE_AUTH_EMULATOR_HOST: z.string().min(1).optional(),
    WAHA_WEBHOOK_HMAC_KEY: z.string().min(32),
    WEB_ORIGIN: z.url().transform((value) => new URL(value).origin),
  })
  .refine(
    (env) =>
      !env.FIREBASE_PROJECT_ID.startsWith('demo-') ||
      (env.FIRESTORE_EMULATOR_HOST && env.FIREBASE_AUTH_EMULATOR_HOST),
    {
      message:
        'Um projeto de demonstração exige os emuladores de Auth e Firestore.',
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
    FIREBASE_WEB_API_KEY: env.FIREBASE_WEB_API_KEY ?? 'demo-key',
    TELOS_API_HOST:
      env.TELOS_API_HOST ??
      (env.FIREBASE_PROJECT_ID.startsWith('demo-') ? '127.0.0.1' : '0.0.0.0'),
  };
}
