import { Inject, Injectable } from '@nestjs/common';
import { withDeadline } from '../../../infra/deadline.js';
import { CloudTasksEnvios, OutboxRepository } from '../../eventos/index.js';
import { DistribuicaoRepository } from '../infra/distribuicao.repository.js';
import { PresencaRepository } from '../infra/presenca.repository.js';

@Injectable()
export class ProcessarDistribuicao {
  constructor(
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(PresencaRepository) private readonly presenca: PresencaRepository,
    @Inject(DistribuicaoRepository)
    private readonly distribuicao: DistribuicaoRepository,
    @Inject(CloudTasksEnvios) private readonly tasks: CloudTasksEnvios,
  ) {}

  async executar(eventId: string, agora = new Date()) {
    const pedido = await withDeadline(
      this.outbox.buscarPedidoDistribuicao(eventId),
      5_000,
    );
    if (!pedido || pedido.distribuicaoPendenteEm > agora)
      return { resultado: 'ignorada' as const };
    const online =
      pedido.tipo === 'distribution.return.requested'
        ? new Map()
        : await this.presenca.consultar(pedido.empresaId);
    const { resultado, proximo } = await withDeadline(
      this.distribuicao.consumir(eventId, online, agora),
      8_000,
    );
    if (proximo) await this.tasks.publicarDistribuicao(proximo);
    return resultado;
  }
}
