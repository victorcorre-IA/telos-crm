import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { withDeadline } from '../../../infra/deadline.js';
import { CloudTasksEnvios, OutboxRepository } from '../../eventos/index.js';
import { ProcessarTurnoIa } from './processar-turno-ia.js';
import { ProcessarPassagem } from './processar-passagem.js';

@Injectable()
export class RecuperarTurnosIa
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RecuperarTurnosIa.name);
  private timer?: NodeJS.Timeout;
  private trabalhando = false;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(CloudTasksEnvios) private readonly tasks: CloudTasksEnvios,
    @Inject(ProcessarTurnoIa) private readonly processar: ProcessarTurnoIa,
    @Inject(ProcessarPassagem) private readonly passagens: ProcessarPassagem,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get<boolean>('TELOS_IA_LOCAL')) return;
    this.timer = setInterval(() => {
      if (this.trabalhando) return;
      this.trabalhando = true;
      void this.executar(true)
        .catch(() => this.logger.warn({ evento: 'outbox.ia.recuperacao' }))
        .finally(() => {
          this.trabalhando = false;
        });
    }, 750);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async executar(local = false) {
    const agora = new Date();
    const pedidos = await withDeadline(
      this.outbox.buscarTurnosIaDisponiveis(agora),
      5_000,
    );
    const resultados = await Promise.allSettled(
      pedidos.map((pedido) => {
        if (!local) return this.tasks.agendarTurnoIa(pedido, agora);
        return pedido.tipo === 'handoff.requested'
          ? this.passagens.executar(pedido.eventId)
          : this.processar.executar(pedido.eventId);
      }),
    );
    for (const [indice, resultado] of resultados.entries()) {
      if (resultado.status === 'rejected') {
        const { empresaId, traceId } = pedidos[indice];
        this.logger.warn({
          evento: 'outbox.ia.processamento',
          empresaId,
          traceId,
        });
      }
    }
    if (!local && resultados.some(({ status }) => status === 'rejected'))
      throw new Error('Agendamento de Turno da IA incompleto.');
  }
}
