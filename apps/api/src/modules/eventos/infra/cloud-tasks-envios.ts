import { createHash } from 'node:crypto';
import { CloudTasksClient } from '@google-cloud/tasks';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  EnvioEvento,
  TarefaIa,
  TarefaDistribuicao,
} from '@telos/contracts';
import { z } from 'zod';

@Injectable()
export class CloudTasksEnvios {
  private cliente?: CloudTasksClient;
  private readonly logger = new Logger(CloudTasksEnvios.name);

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  agendar(evento: EnvioEvento, recuperacao?: Date) {
    return this.publicar(
      'envios',
      evento.eventId,
      evento.disponivelEm,
      recuperacao,
    );
  }

  agendarDistribuicao(
    evento: Pick<TarefaDistribuicao, 'eventId' | 'distribuicaoPendenteEm'>,
    recuperacao?: Date,
  ) {
    return this.publicar(
      'distribuicao',
      evento.eventId,
      evento.distribuicaoPendenteEm,
      recuperacao,
    );
  }

  publicarDistribuicao(
    evento: Pick<
      TarefaDistribuicao,
      'eventId' | 'distribuicaoPendenteEm' | 'empresaId' | 'traceId'
    >,
  ) {
    // O Scheduler recupera o outbox após falha entre a transação e esta publicação.
    return this.agendarDistribuicao(evento).catch(() => {
      this.logger.warn({
        evento: 'outbox.distribuicao.agendamento',
        empresaId: evento.empresaId,
        traceId: evento.traceId,
      });
    });
  }

  agendarTurnoIa(evento: TarefaIa, recuperacao?: Date) {
    return this.publicar(
      evento.tipo === 'handoff.requested' ? 'ia/passagens' : 'ia',
      evento.eventId,
      evento.iaDisponivelEm,
      recuperacao,
    );
  }

  publicarTurnoIa(evento: TarefaIa) {
    return this.agendarTurnoIa(evento).catch(() => {
      this.logger.warn({
        evento: 'outbox.ia.agendamento',
        empresaId: evento.empresaId,
        traceId: evento.traceId,
      });
    });
  }

  private async publicar(
    destino: 'envios' | 'distribuicao' | 'ia' | 'ia/passagens',
    eventId: string,
    disponivelEm: Date,
    recuperacao?: Date,
  ) {
    const fila = this.config.get<string>('TELOS_CLOUD_TASKS_QUEUE');
    if (!fila) return;
    this.cliente ??= new CloudTasksClient();
    const alvo = this.config.getOrThrow<string>('TELOS_ENVIOS_URL');
    const conta = this.config.getOrThrow<string>(
      'TELOS_ENVIOS_SERVICE_ACCOUNT',
    );
    const chave = createHash('sha256')
      .update(
        JSON.stringify([
          destino,
          eventId,
          disponivelEm.getTime(),
          recuperacao ? Math.floor(recuperacao.getTime() / 60_000) : null,
        ]),
      )
      .digest('hex');
    try {
      await this.cliente.createTask(
        {
          parent: fila,
          task: {
            name: fila + '/tasks/' + chave,
            scheduleTime: {
              seconds: Math.ceil(disponivelEm.getTime() / 1000),
            },
            dispatchDeadline: { seconds: destino === 'ia' ? 60 : 30 },
            httpRequest: {
              httpMethod: 'POST',
              url: new URL(
                '/interno/' + destino + '/' + eventId,
                alvo,
              ).toString(),
              oidcToken: { serviceAccountEmail: conta, audience: alvo },
            },
          },
        },
        { timeout: 4_000, retry: null },
      );
    } catch (erro) {
      // O mesmo evento e prazo podem ser agendados novamente após uma resposta incerta.
      if (!z.object({ code: z.literal(6) }).safeParse(erro).success) throw erro;
    }
  }
}
