import { Inject, Injectable } from '@nestjs/common';
import { withDeadline } from '../../../infra/deadline.js';
import { DespacharEnvios, PassagensRepository } from '../../conversas/index.js';
import { CloudTasksEnvios, OutboxRepository } from '../../eventos/index.js';

@Injectable()
export class ProcessarPassagem {
  constructor(
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(PassagensRepository)
    private readonly passagens: PassagensRepository,
    @Inject(DespacharEnvios) private readonly despachar: DespacharEnvios,
    @Inject(CloudTasksEnvios) private readonly tasks: CloudTasksEnvios,
  ) {}

  async executar(eventId: string, agora = new Date()) {
    const pedido = await withDeadline(
      this.outbox.buscarTarefaIa(eventId),
      5_000,
    );
    if (pedido?.tipo !== 'handoff.requested' || pedido.iaDisponivelEm > agora)
      return null;
    const falas = await withDeadline(
      this.passagens.falasDoContato(pedido),
      5_000,
    );
    const resultado = await withDeadline(
      this.passagens.consumir(eventId, falas, agora),
      7_000,
    );
    if (resultado?.aviso) await this.despachar.agendar(resultado.aviso);
    if (resultado?.distribuicao)
      await this.tasks.publicarDistribuicao(resultado.distribuicao);
    return resultado;
  }
}
