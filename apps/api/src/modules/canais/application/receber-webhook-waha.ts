import { Inject, Injectable } from '@nestjs/common';
import type { WahaMensagem } from '@telos/contracts';
import { RegistrarMensagemRecebida } from '../../conversas/index.js';
import { LinhaWebhookRepository } from '../infra/linha-webhook.repository.js';

export class WebhookWahaNaoAutorizado extends Error {}

@Injectable()
export class ReceberWebhookWaha {
  constructor(
    @Inject(LinhaWebhookRepository)
    private readonly linhas: LinhaWebhookRepository,
    @Inject(RegistrarMensagemRecebida)
    private readonly registrarMensagem: RegistrarMensagemRecebida,
  ) {}

  async executar(token: string, evento: WahaMensagem, bruta: string) {
    const destino = await this.linhas.buscarPorToken(token);
    if (!destino || destino.linha.wahaSessao !== evento.session)
      throw new WebhookWahaNaoAutorizado();
    const { id, from, fromMe, hasMedia, body, timestamp, _data } =
      evento.payload;
    if (
      fromMe ||
      hasMedia ||
      !body?.trim() ||
      !/^\d+@(c\.us|lid|s\.whatsapp\.net)$/.test(from)
    ) {
      return 'ignorada';
    }

    await this.registrarMensagem.executar({
      empresaId: destino.empresaId,
      linhaId: destino.linhaId,
      mensagemId: id,
      chatId: from,
      nome: _data?.pushName?.trim() || null,
      texto: body,
      enviadaEm: new Date(timestamp * 1_000),
      bruta,
    });
    return 'registrada';
  }
}
