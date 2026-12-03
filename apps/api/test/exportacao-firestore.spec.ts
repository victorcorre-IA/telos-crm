import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { exportarFirestore } from '../src/infra/bigquery/exportar-firestore.js';

const projectId = 'demo-telos';
const app = initializeApp({ projectId }, 'exportacao-firestore');
const firestore = getFirestore(app);

afterAll(() => deleteApp(app));

it('exporta documentos de subcoleções e da raiz no mesmo instante, mesmo com uma escrita entre páginas', async () => {
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBeTruthy();
  const empresaId = `exportacao-${randomUUID()}`;
  const caminho = `empresas/${empresaId}/conversas/conversa-1/mensagens`;
  onTestFinished(async () => {
    await firestore
      .batch()
      .delete(firestore.doc(`empresas/${empresaId}`))
      .delete(firestore.doc(`${caminho}/a`))
      .delete(firestore.doc(`${caminho}/b`))
      .delete(firestore.doc(`outbox/${empresaId}`))
      .commit();
  });
  await firestore
    .doc(`empresas/${empresaId}`)
    .set({ nome: 'Empresa de teste' });
  await firestore.doc(`${caminho}/a`).set({ texto: 'Primeira mensagem' });
  await firestore.doc(`${caminho}/b`).set({ texto: 'Antes da exportação' });
  await firestore.doc(`outbox/${empresaId}`).set({ empresaId });

  const linhas: string[] = [];
  const destino = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      const linha = chunk.toString('utf8');
      linhas.push(linha);
      if (!linha.includes(`"caminho":"${caminho}/a"`)) {
        callback();
        return;
      }
      void firestore
        .doc(`${caminho}/b`)
        .set({ texto: 'Alterada durante a exportação' })
        .then(
          () => callback(),
          (error: Error) => callback(error),
        );
    },
    highWaterMark: 1,
  });

  await exportarFirestore({
    projectId,
    hostEmulator: process.env.FIRESTORE_EMULATOR_HOST,
    exportacaoId: 'teste-1',
    pageSize: 1,
    destino,
    signal: AbortSignal.timeout(30_000),
  });

  const documentos: unknown[] = linhas.map((linha) => JSON.parse(linha));
  expect(documentos).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ tipo: 'snapshot', exportacao_id: 'teste-1' }),
      expect.objectContaining({
        grupo: 'mensagens',
        caminho: `${caminho}/b`,
        empresa_id: empresaId,
        dados: { texto: { stringValue: 'Antes da exportação' } },
      }),
      expect.objectContaining({
        grupo: 'outbox',
        caminho: `outbox/${empresaId}`,
        empresa_id: empresaId,
      }),
    ]),
  );
  expect(
    documentos.filter((doc) =>
      JSON.stringify(doc).includes(`"caminho":"${caminho}/a"`),
    ),
  ).toHaveLength(1);
  expect(
    new Set(
      documentos.map((doc) => (doc as { capturado_em: string }).capturado_em),
    ).size,
  ).toBe(1);
}, 35_000);
