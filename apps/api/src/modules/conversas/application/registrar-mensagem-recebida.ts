import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Contato, MensagemRecebida, WebhookWaha } from '@telos/contracts';
import { CloudTasksEnvios } from '../../eventos/index.js';
import { identificarOptOut } from '../domain/politica-envio.js';
import { hashIds } from '../domain/ids.js';
import { ConversasRepository } from '../infra/conversas.repository.js';

type Entrada = WebhookWaha & {
  mensagemId: string;
  chatId: string;
  nome: string | null;
  texto: string;
  enviadaEm: Date;
  bruta: string;
};

@Injectable()
export class RegistrarMensagemRecebida {
  private readonly logger = new Logger(RegistrarMensagemRecebida.name);
  constructor(
    @Inject(ConversasRepository)
    private readonly conversas: ConversasRepository,
    @Inject(CloudTasksEnvios) private readonly tasks: CloudTasksEnvios,
  ) {}

  async executar(entrada: Entrada) {
    const {
      empresaId,
      linhaId,
      mensagemId,
      chatId,
      nome,
      texto,
      enviadaEm,
      bruta,
    } = entrada;
    const contatoId = hashIds(empresaId, chatId);
    const conversaId = hashIds(linhaId, contatoId);
    const eventId = hashIds(
      'message.received',
      empresaId,
      conversaId,
      mensagemId,
    );
    const traceId = randomUUID();
    const recebidaEm = new Date();

    const contatoNovo: Contato = {
      nome,
      telefone: /^\d+@c\.us$/.test(chatId) ? chatId.split('@')[0] : null,
      whatsappIds: [chatId],
      donoCarteiraId: null,
      origemLinhaId: linhaId,
      optOut: identificarOptOut(texto),
      forcaHumano: false,
    };
    const mensagem: Omit<MensagemRecebida, 'atendimentoId'> = {
      texto,
      enviadaEm,
      recebidaEm,
      bruta,
    };

    const pedido = await this.conversas.registrarRecebimento({
      empresaId,
      linhaId,
      contatoId,
      conversaId,
      mensagemId,
      eventId,
      traceId,
      contatoNovo,
      mensagem,
    });
    if (pedido) {
      // O outbox cobre uma interrupção entre o commit e a publicação.
      void this.tasks.agendarDistribuicao(pedido).catch(() => {
        this.logger.warn({
          evento: 'outbox.distribuicao.agendamento',
          empresaId,
          traceId,
        });
      });
    }
  }
}
