import type { Contato, Conversa, PedidoPassagem } from '@telos/contracts';

type ConversaDaPassagem = Pick<
  Conversa,
  | 'estado'
  | 'revisao'
  | 'donoId'
  | 'passagemId'
  | 'passagemPendenteId'
  | 'aguardandoDesde'
  | 'distribuicaoSolicitadaNaRevisao'
  | 'distribuicaoPedidoId'
>;

export const silencioAteDevolverAoBot = new Date('9999-12-31T00:00:00Z');
export const avisoPassagem =
  'Vou encaminhar seu atendimento a uma pessoa da equipe.';

export function decidirPassagem(
  conversa: ConversaDaPassagem,
  pedido: Pick<PedidoPassagem, 'eventId' | 'revisao'>,
  contato: Pick<Contato, 'optOut' | 'bloqueado'>,
) {
  if (
    conversa.revisao !== pedido.revisao ||
    conversa.passagemPendenteId !== pedido.eventId ||
    conversa.estado === 'encerrada'
  )
    return null;
  const estado = conversa.donoId ? 'comAtendente' : 'aguardandoHumano';
  return {
    estado,
    solicitarDistribuicao:
      !conversa.donoId &&
      (conversa.estado === 'iaAtendendo' ||
        conversa.distribuicaoSolicitadaNaRevisao !== pedido.revisao ||
        conversa.distribuicaoPedidoId === undefined),
    avisar:
      !contato.optOut &&
      !contato.bloqueado &&
      !conversa.passagemId &&
      conversa.aguardandoDesde !== null,
  };
}
