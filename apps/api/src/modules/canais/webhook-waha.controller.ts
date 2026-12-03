import {
  Body,
  Controller,
  Inject,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import { wahaMensagemSchema, type WahaMensagem } from '@telos/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { withDeadline } from '../../infra/deadline.js';
import { ZodValidationPipe } from '../../infra/zod-validation.pipe.js';
import {
  ReceberWebhookWaha,
  WebhookWahaNaoAutorizado,
} from './application/receber-webhook-waha.js';
import { WahaHmacGuard } from './waha-hmac.guard.js';

@Controller('webhooks/waha')
export class WebhookWahaController {
  constructor(
    @Inject(ReceberWebhookWaha) private readonly receber: ReceberWebhookWaha,
  ) {}

  @Post(':token')
  @UseGuards(WahaHmacGuard)
  async receberMensagem(
    @Param('token', new ZodValidationPipe(z.string().min(1).max(256)))
    token: string,
    @Body(new ZodValidationPipe(wahaMensagemSchema)) evento: WahaMensagem,
    @Req() request: RawBodyRequest<Request>,
    @Res() response: Response,
  ) {
    if (!request.rawBody)
      throw new UnauthorizedException('Webhook WAHA não autorizado.');
    try {
      // Se o prazo expirar antes da confirmação, a reentrega usa os mesmos IDs.
      const resultado = await withDeadline(
        this.receber.executar(token, evento, request.rawBody.toString('utf8')),
        8_000,
      );
      response.status(resultado === 'registrada' ? 200 : 204).end();
    } catch (error) {
      if (error instanceof WebhookWahaNaoAutorizado)
        throw new UnauthorizedException('Webhook WAHA não autorizado.');
      throw new ServiceUnavailableException(
        'Gravação da mensagem ainda não confirmada.',
      );
    }
  }
}
