import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { withDeadline } from '../../../infra/deadline.js';
import { WahaEnvioClient } from '../../canais/index.js';
import { proximaJanelaDeEnvio } from '../domain/politica-envio.js';
import { EnviosRepository } from '../infra/envios.repository.js';

@Injectable()
export class ProcessarEnvio {
  constructor(
    @Inject(EnviosRepository) private readonly envios: EnviosRepository,
    @Inject(WahaEnvioClient) private readonly waha: WahaEnvioClient,
  ) {}

  async executar(eventId: string, agora = new Date()) {
    const inicio = performance.now();
    const intervalo = randomInt(1_200, 2_001);
    const proximo = await withDeadline(
      this.envios.preparar(eventId, agora, intervalo),
      6_000,
    );
    if (proximo.tipo === 'concluido') return null;
    if (proximo.tipo === 'adiado') return proximo.evento;

    const antesDaChamada = new Date(
      agora.getTime() + Math.ceil(performance.now() - inicio),
    );
    const janela = proximaJanelaDeEnvio(antesDaChamada, proximo.fuso);
    if (janela > antesDaChamada) {
      return withDeadline(
        this.envios.adiarReserva(proximo.evento, janela),
        6_000,
      );
    }

    const resultado = await this.waha.enviarTexto(
      proximo.linha,
      proximo.chatId,
      proximo.texto,
    );
    const termino = new Date(
      agora.getTime() + Math.ceil(performance.now() - inicio),
    );
    await withDeadline(
      this.envios.concluirEnvio(
        proximo.evento,
        resultado,
        termino,
        proximo.ate,
        intervalo,
      ),
      6_000,
    );
    return null;
  }
}
