import { Inject, Injectable } from '@nestjs/common';
import { withDeadline } from '../../../infra/deadline.js';
import { OutboxRepository } from '../../eventos/index.js';
import { DistribuicaoRepository } from '../infra/distribuicao.repository.js';
import { PresencaRepository } from '../infra/presenca.repository.js';

@Injectable()
export class ProcessarDistribuicao {
  constructor(
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(PresencaRepository) private readonly presenca: PresencaRepository,
    @Inject(DistribuicaoRepository)
    private readonly distribuicao: DistribuicaoRepository,
  ) {}

  async executar(eventId: string, agora = new Date()) {
    const pedido = await withDeadline(
      this.outbox.buscarPedidoDistribuicao(eventId),
      5_000,
    );
    if (!pedido || pedido.distribuicaoPendenteEm > agora)
      return { resultado: 'ignorada' as const };
    const online = await this.presenca.consultar(pedido.empresaId);
    return withDeadline(
      this.distribuicao.consumir(eventId, online, agora),
      8_000,
    );
  }
}
