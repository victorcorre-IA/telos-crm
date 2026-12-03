import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Conversa, PedidoDevolucao } from '@telos/contracts';
import type { Transaction } from 'firebase-admin/firestore';
import { OutboxRepository } from '../../eventos/index.js';
import { hashIds } from '../domain/ids.js';

@Injectable()
export class PrazoDevolucao {
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
  ) {}

  registrar(
    transaction: Transaction,
    {
      eventId,
      traceId,
      empresaId,
      conversaId,
      contatoId,
      donoId,
      revisao,
      ocorridoEm,
    }: Omit<PedidoDevolucao, 'tipo' | 'distribuicaoPendenteEm'>,
    conversa: Pick<Conversa, 'aguardandoDesde' | 'devolucoes'>,
  ) {
    if (!conversa.aguardandoDesde || (conversa.devolucoes ?? 0) >= 2)
      return null;
    const pedido: PedidoDevolucao = {
      tipo: 'distribution.return.requested',
      eventId: hashIds('distribution.return.requested', eventId),
      traceId,
      empresaId,
      conversaId,
      contatoId,
      donoId,
      revisao,
      ocorridoEm,
      distribuicaoPendenteEm: new Date(
        ocorridoEm.getTime() +
          this.config.getOrThrow<number>('TELOS_DEVOLUCAO_PRAZO_MS'),
      ),
    };
    this.outbox.registrar(transaction, pedido);
    return pedido;
  }
}
