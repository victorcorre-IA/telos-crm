import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Contato, MensagemRecebida, WebhookWaha } from '@telos/contracts';
import { CloudTasksEnvios } from '../../eventos/index.js';
import { classificarOptOut } from '../domain/politica-envio.js';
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

    const pedidoOptOut = classificarOptOut(texto);
    const contatoNovo: Contato = {
      nome,
      telefone: /^\d+@c\.us$/.test(chatId) ? chatId.split('@')[0] : null,
      whatsappIds: [chatId],
      donoCarteiraId: null,
      origemLinhaId: linhaId,
      optOut: pedidoOptOut === 'inequivoco',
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
      optOutAmbiguo: pedidoOptOut === 'ambiguo',
    });
    if (pedido?.distribuicao)
      void this.tasks.publicarDistribuicao(pedido.distribuicao);
    if (pedido?.ia) void this.tasks.publicarTurnoIa(pedido.ia);
  }
}
