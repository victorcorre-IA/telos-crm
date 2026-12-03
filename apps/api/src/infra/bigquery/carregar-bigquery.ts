import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';

const jobSchema = z.object({
  status: z.object({
    state: z.enum(['PENDING', 'RUNNING', 'DONE']),
    errorResult: z.object({ reason: z.string().optional() }).optional(),
  }),
  statistics: z
    .object({
      load: z.object({ outputRows: z.string().regex(/^\d+$/) }).optional(),
    })
    .optional(),
});
const conflitoSchema = z.object({
  response: z.object({ status: z.literal(409) }),
});

interface Carga {
  request: (
    method: 'POST' | 'GET',
    path: string,
    data?: object,
  ) => Promise<unknown>;
  projectId: string;
  dataset: string;
  location: string;
  exportacaoId: string;
  sourceUri: string;
  signal?: AbortSignal;
}

export async function carregarBigQuery({
  request,
  projectId,
  dataset,
  location,
  exportacaoId,
  sourceUri,
  signal = AbortSignal.timeout(600_000),
}: Carga) {
  const jobs = `/projects/${projectId}/jobs`;
  const jobId = `firestore_${exportacaoId}`;
  const jobPath = `${jobs}/${jobId}?location=${encodeURIComponent(location)}`;
  const opcoes = {
    jobReference: { jobId, location },
    configuration: {
      jobTimeoutMs: '600000',
      load: {
        sourceUris: [sourceUri],
        sourceFormat: 'NEWLINE_DELIMITED_JSON',
        destinationTable: {
          projectId,
          datasetId: dataset,
          tableId: 'documentos_snapshot',
        },
        createDisposition: 'CREATE_NEVER',
        writeDisposition: 'WRITE_APPEND',
        maxBadRecords: 0,
      },
    },
  };

  let resultado: unknown;
  try {
    resultado = await request('POST', jobs, opcoes);
  } catch (error) {
    if (!conflitoSchema.safeParse(error).success) throw error;
    resultado = await request('GET', jobPath);
  }

  let job = jobSchema.parse(resultado);
  while (job.status.state !== 'DONE') {
    await setTimeout(2_000, undefined, { signal });
    job = jobSchema.parse(await request('GET', jobPath));
  }
  if (job.status.errorResult || !job.statistics?.load) {
    throw new Error('BigQuery não confirmou a carga do snapshot');
  }
  return Number(job.statistics.load.outputRows);
}
