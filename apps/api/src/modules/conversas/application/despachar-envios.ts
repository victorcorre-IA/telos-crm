import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvioEvento } from '@telos/contracts';
import { withDeadline } from '../../../infra/deadline.js';
import { CloudTasksEnvios, OutboxRepository } from '../../eventos/index.js';
import { ProcessarEnvio } from './processar-envio.js';

@Injectable()
export class DespacharEnvios
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(DespacharEnvios.name);
  private timer?: NodeJS.Timeout;
  private executando = false;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(CloudTasksEnvios) private readonly tasks: CloudTasksEnvios,
    @Inject(ProcessarEnvio) private readonly processar: ProcessarEnvio,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get<boolean>('TELOS_ENVIO_LOCAL')) return;
    this.timer = setInterval(() => {
      if (this.executando) return;
      this.executando = true;
      void this.recuperar(true)
        .catch(() => {
          this.logger.warn({ evento: 'outbox.envios.recuperacao' });
        })
        .finally(() => {
          this.executando = false;
        });
    }, 650);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async agendar(evento: EnvioEvento) {
    try {
      await this.tasks.agendar(evento);
    } catch {
      this.logger.warn({
        evento: 'outbox.envios.agendamento',
        traceId: evento.traceId,
        empresaId: evento.empresaId,
      });
    }
  }

  async recuperar(local = false) {
    const agora = new Date();
    const eventos = await withDeadline(
      this.outbox.buscarEnviosDisponiveis(agora),
      6_000,
    );
    const resultados = await Promise.allSettled(
      eventos.map((evento) =>
        local
          ? this.processar.executar(evento.eventId)
          : this.tasks.agendar(evento, agora),
      ),
    );
    for (const [indice, resultado] of resultados.entries()) {
      if (resultado.status === 'rejected') {
        const { traceId, empresaId } = eventos[indice];
        this.logger.warn({
          evento: 'outbox.envios.processamento',
          traceId,
          empresaId,
        });
      }
    }
    if (!local && resultados.some(({ status }) => status === 'rejected'))
      throw new Error('Agendamento incompleto.');
  }
}
