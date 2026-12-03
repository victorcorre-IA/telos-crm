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
import { ProcessarDistribuicao } from './processar-distribuicao.js';

@Injectable()
export class RecuperarDistribuicoes
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RecuperarDistribuicoes.name);
  private timer?: NodeJS.Timeout;
  private trabalhando = false;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(CloudTasksEnvios) private readonly tasks: CloudTasksEnvios,
    @Inject(ProcessarDistribuicao)
    private readonly processar: ProcessarDistribuicao,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get<boolean>('TELOS_DISTRIBUICAO_LOCAL')) return;
    this.timer = setInterval(() => {
      if (this.trabalhando) return;
      this.trabalhando = true;
      void this.executar(true)
        .catch(() => {
          this.logger.warn({ evento: 'outbox.distribuicao.recuperacao' });
        })
        .finally(() => {
          this.trabalhando = false;
        });
    }, 650);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async executar(local = false) {
    const agora = new Date();
    const pedidos = await withDeadline(
      this.outbox.buscarDistribuicoesDisponiveis(agora),
      5_000,
    );
    const resultados = await Promise.allSettled(
      pedidos.map((pedido) =>
        local
          ? this.processar.executar(pedido.eventId)
          : this.tasks.agendarDistribuicao(pedido, agora),
      ),
    );
    for (const [indice, resultado] of resultados.entries()) {
      if (resultado.status === 'rejected') {
        const { empresaId, traceId } = pedidos[indice];
        this.logger.warn({
          evento: 'outbox.distribuicao.processamento',
          empresaId,
          traceId,
        });
      }
    }
    if (!local && resultados.some(({ status }) => status === 'rejected'))
      throw new Error('Agendamento de Distribuição incompleto.');
  }
}
