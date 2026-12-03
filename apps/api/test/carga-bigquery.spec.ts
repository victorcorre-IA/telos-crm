import { carregarBigQuery } from '../src/infra/bigquery/carregar-bigquery.js';

it('reusa a carga com o mesmo identificador quando o BigQuery já recebeu o pedido', async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce({ response: { status: 409 } })
    .mockResolvedValueOnce({
      status: { state: 'DONE' },
      statistics: { load: { outputRows: '3' } },
    });

  await expect(
    carregarBigQuery({
      request,
      projectId: 'telos',
      dataset: 'analytics',
      location: 'southamerica-east1',
      exportacaoId: 'execucao-1',
      sourceUri: 'gs://telos-staging/execucao-1.ndjson',
    }),
  ).resolves.toBe(3);

  expect(request).toHaveBeenNthCalledWith(
    1,
    'POST',
    '/projects/telos/jobs',
    expect.objectContaining({
      jobReference: {
        jobId: 'firestore_execucao-1',
        location: 'southamerica-east1',
      },
      configuration: expect.objectContaining({
        load: expect.objectContaining({
          createDisposition: 'CREATE_NEVER',
          writeDisposition: 'WRITE_APPEND',
          maxBadRecords: 0,
        }),
      }),
    }),
  );
  expect(request).toHaveBeenNthCalledWith(
    2,
    'GET',
    '/projects/telos/jobs/firestore_execucao-1?location=southamerica-east1',
  );
});
