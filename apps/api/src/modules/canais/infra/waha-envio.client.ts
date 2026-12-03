import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { documentoIdSchema, linhaSchema } from '@telos/contracts';
import { z } from 'zod';

export type ResultadoWaha =
  | { estado: 'enviada'; wahaMensagemId: string }
  | { estado: 'incerta' | 'falhou' };

@Injectable()
export class WahaEnvioClient {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async enviarTexto(
    linha: z.output<typeof linhaSchema>,
    chatId: string,
    text: string,
  ): Promise<ResultadoWaha> {
    const base = new URL(linha.wahaServidor);
    base.pathname = base.pathname.replace(/\/$/, '') + '/api/sendText';
    base.search = '';
    base.hash = '';
    const chave = this.config.get<string>('WAHA_API_KEY');
    try {
      const resposta = await fetch(base, {
        redirect: 'error',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(chave && { 'X-Api-Key': chave }),
        },
        body: JSON.stringify({
          session: linha.wahaSessao,
          chatId,
          text,
          linkPreview: false,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if ([400, 401, 403, 404, 422].includes(resposta.status))
        return { estado: 'falhou' };
      if (!resposta.ok) return { estado: 'incerta' };
      const envio = z
        .object({ id: documentoIdSchema })
        .safeParse(await resposta.json());
      return envio.success
        ? { estado: 'enviada', wahaMensagemId: envio.data.id }
        : { estado: 'incerta' };
    } catch {
      return { estado: 'incerta' };
    }
  }
}
