import type { Conversa, PedidoDevolucao } from '@telos/contracts';

type Resumo = Pick<
  Conversa,
  | 'estado'
  | 'revisao'
  | 'donoId'
  | 'devolucaoPendenteId'
  | 'devolucoes'
  | 'exclusoesRodizio'
>;

export function decidirDevolucao(
  conversa: Resumo,
  pedido: Pick<PedidoDevolucao, 'eventId' | 'donoId' | 'revisao'>,
  agora: Date,
) {
  const devolucoes = conversa.devolucoes ?? 0;
  if (
    conversa.estado !== 'comAtendente' ||
    conversa.donoId !== pedido.donoId ||
    conversa.revisao !== pedido.revisao ||
    conversa.devolucaoPendenteId !== pedido.eventId ||
    devolucoes >= 2
  )
    return null;

  return {
    devolucoes: devolucoes + 1,
    exclusoesRodizio: [
      ...(conversa.exclusoesRodizio ?? []).filter(
        ({ uid, ate }) => uid !== pedido.donoId && ate > agora,
      ),
      {
        uid: pedido.donoId,
        ate: new Date(agora.getTime() + 24 * 60 * 60 * 1_000),
      },
    ],
  };
}
