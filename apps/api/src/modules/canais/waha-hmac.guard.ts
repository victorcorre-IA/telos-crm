import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
  type RawBodyRequest,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

@Injectable()
export class WahaHmacGuard implements CanActivate {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext) {
    const request = context
      .switchToHttp()
      .getRequest<RawBodyRequest<Request>>();
    const assinatura = request.get('x-webhook-hmac');
    if (
      !request.rawBody ||
      !assinatura ||
      !/^[a-f0-9]{128}$/i.test(assinatura)
    ) {
      throw new UnauthorizedException('Webhook WAHA não autorizado.');
    }
    const digest = createHmac(
      'sha512',
      this.config.getOrThrow<string>('WAHA_WEBHOOK_HMAC_KEY'),
    )
      .update(request.rawBody)
      .digest();
    if (!timingSafeEqual(digest, Buffer.from(assinatura, 'hex'))) {
      throw new UnauthorizedException('Webhook WAHA não autorizado.');
    }
    return true;
  }
}
