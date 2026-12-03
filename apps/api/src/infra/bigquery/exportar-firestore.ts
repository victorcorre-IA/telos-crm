import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GoogleAuth } from 'google-auth-library';
import { z } from 'zod';

const grupos = [
  'empresas',
  'atendentes',
  'dispositivos',
  'linhas',
  'contatos',
  'conversas',
  'mensagens',
  'atendimentos',
  'turnosIa',
  'controle',
  'equipeTelos',
  'webhooksWaha',
  'outbox',
  'consumos',
];
const documentoSchema = z.object({
  name: z.string().min(1),
  fields: z.record(z.string(), z.json()).default({}),
});
const respostaSchema = z.array(
  z.object({
    document: documentoSchema.optional(),
    readTime: z.iso.datetime().optional(),
  }),
);
const empresaNaRaizSchema = z.object({ stringValue: z.string() });

interface Exportacao {
  projectId: string;
  hostEmulator?: string;
  exportacaoId: string;
  pageSize?: number;
  destino: Writable;
  signal: AbortSignal;
}

export async function exportarFirestore({
  projectId,
  hostEmulator,
  exportacaoId,
  pageSize = 50,
  destino,
  signal,
}: Exportacao) {
  const prefixo = `projects/${projectId}/databases/(default)/documents`;
  const origem = hostEmulator
    ? `http://${hostEmulator}`
    : 'https://firestore.googleapis.com';
  const url = `${origem}/v1/${prefixo}:runQuery`;
  const auth = hostEmulator
    ? undefined
    : new GoogleAuth({
        scopes: ['https://www.googleapis.com/auth/datastore'],
      });

  async function consultar(
    grupo: string,
    limit: number,
    readTime?: string,
    cursor?: string,
  ) {
    const data = {
      readTime,
      structuredQuery: {
        from: [{ collectionId: grupo, allDescendants: true }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        startAt: cursor
          ? { values: [{ referenceValue: cursor }], before: false }
          : undefined,
        limit,
      },
    };
    const etapa = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
    if (auth) {
      const resposta = await auth.request<unknown>({
        url,
        method: 'POST',
        data,
        signal: etapa,
        timeout: 30_000,
        retry: false,
      });
      return respostaSchema.parse(resposta.data);
    }
    const resposta = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer owner',
      },
      body: JSON.stringify(data),
      signal: etapa,
    });
    if (!resposta.ok)
      throw new Error(`Consulta ao Firestore falhou (${resposta.status})`);
    return respostaSchema.parse(await resposta.json());
  }

  let capturadoEm: string | undefined;
  let documentos = 0;
  async function* linhas() {
    // A leitura do servidor fixa o mesmo instante para todas as páginas e coleções.
    capturadoEm = (await consultar('empresas', 1)).find(
      (item) => item.readTime,
    )?.readTime;
    if (!capturadoEm)
      throw new Error('Firestore não retornou o instante da captura');

    const metadados = {
      exportacao_id: exportacaoId,
      capturado_em: capturadoEm,
    };
    for (const grupo of grupos) {
      let cursor: string | undefined;
      do {
        const pagina = await consultar(grupo, pageSize, capturadoEm, cursor);
        const registros = pagina.flatMap(({ document }) =>
          document ? [document] : [],
        );
        for (const doc of registros) {
          if (!doc.name.startsWith(`${prefixo}/`)) {
            throw new Error(
              'Firestore retornou documento fora do banco da exportação',
            );
          }
          const caminho = doc.name.slice(prefixo.length + 1);
          const segmentos = caminho.split('/');
          const empresaId =
            segmentos[0] === 'empresas'
              ? segmentos[1]
              : empresaNaRaizSchema.safeParse(doc.fields.empresaId).data
                  ?.stringValue;
          documentos++;
          yield (
            JSON.stringify({
              ...metadados,
              tipo: 'documento',
              grupo,
              caminho,
              empresa_id: empresaId,
              dados: doc.fields,
            }) + '\n'
          );
        }
        cursor =
          registros.length === pageSize ? registros.at(-1)?.name : undefined;
      } while (cursor);
    }
    yield JSON.stringify({ ...metadados, tipo: 'snapshot' }) + '\n';
  }

  await pipeline(Readable.from(linhas()), destino, { signal });
  return { exportacaoId, capturadoEm, documentos };
}
