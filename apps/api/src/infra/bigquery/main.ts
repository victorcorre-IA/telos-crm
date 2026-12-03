import { randomUUID } from 'node:crypto';
import { Storage } from '@google-cloud/storage';
import { GoogleAuth } from 'google-auth-library';
import { z } from 'zod';
import { carregarBigQuery } from './carregar-bigquery.js';
import { exportarFirestore } from './exportar-firestore.js';

const projectIdSchema = z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
const configSchema = z.object({
  FIREBASE_PROJECT_ID: projectIdSchema.refine((id) => !id.startsWith('demo-')),
  TELOS_BIGQUERY_DATASET: z.string().regex(/^[a-zA-Z0-9_]+$/),
  TELOS_BIGQUERY_LOCATION: z.string().regex(/^[a-z0-9-]+$/),
  TELOS_EXPORTACAO_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]+[a-z0-9]$/),
  CLOUD_RUN_EXECUTION: z.string().regex(/^[a-z0-9-]+$/),
});

let fase = 'configuração';
try {
  const signal = AbortSignal.timeout(3_000_000);
  if (process.argv[2] === '--local') {
    const projeto = z
      .object({
        FIREBASE_PROJECT_ID: projectIdSchema.refine((id) =>
          id.startsWith('demo-'),
        ),
        FIRESTORE_EMULATOR_HOST: z.string().regex(/^[a-zA-Z0-9.-]+:\d+$/),
      })
      .parse(process.env);
    fase = 'leitura local';
    await exportarFirestore({
      projectId: projeto.FIREBASE_PROJECT_ID,
      hostEmulator: projeto.FIRESTORE_EMULATOR_HOST,
      exportacaoId: randomUUID(),
      destino: process.stdout,
      signal,
    });
  } else {
    const config = configSchema.parse(process.env);
    const projectId = config.FIREBASE_PROJECT_ID;
    const exportacaoId = config.CLOUD_RUN_EXECUTION;
    const arquivo = `firestore/${exportacaoId}.ndjson`;
    const storage = new Storage({
      projectId,
      timeout: 30_000,
      retryOptions: { maxRetries: 2, totalTimeout: 90 },
    });

    fase = 'exportação para o Cloud Storage';
    const destino = storage
      .bucket(config.TELOS_EXPORTACAO_BUCKET)
      .file(arquivo)
      .createWriteStream({
        resumable: true,
        chunkSize: 8 * 1024 * 1024,
        metadata: { contentType: 'application/x-ndjson' },
        validation: 'crc32c',
        preconditionOpts: { ifGenerationMatch: 0 },
      });
    const snapshot = await exportarFirestore({
      projectId,
      exportacaoId,
      destino,
      signal,
    });

    fase = 'carga no BigQuery';
    const auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/bigquery'],
    });
    const cargaSignal = AbortSignal.any([signal, AbortSignal.timeout(660_000)]);
    const total = await carregarBigQuery({
      projectId,
      exportacaoId,
      dataset: config.TELOS_BIGQUERY_DATASET,
      location: config.TELOS_BIGQUERY_LOCATION,
      sourceUri: `gs://${config.TELOS_EXPORTACAO_BUCKET}/${arquivo}`,
      signal: cargaSignal,
      request: async (method, path, data) => {
        const resposta = await auth.request<unknown>({
          url: `https://bigquery.googleapis.com/bigquery/v2${path}`,
          method,
          data,
          timeout: 30_000,
          retry: false,
          signal: cargaSignal,
        });
        return resposta.data;
      },
    });
    if (total !== snapshot.documentos + 1) {
      throw new Error('Quantidade de linhas da carga diverge do snapshot');
    }
    console.info(
      JSON.stringify({ evento: 'firestore_exportado', ...snapshot }),
    );
  }
} catch (error) {
  console.error(
    JSON.stringify({
      evento: 'exportacao_firestore_falhou',
      fase,
      erro: error instanceof Error ? error.name : 'desconhecido',
      exportacaoId: process.env.CLOUD_RUN_EXECUTION,
    }),
  );
  process.exitCode = 1;
}
