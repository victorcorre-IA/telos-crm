import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { withDeadline } from '../../infra/deadline.js';

@Injectable()
export class EnviosOidcGuard implements CanActivate {
  private readonly cliente = new OAuth2Client();

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async canActivate(context: ExecutionContext) {
    const aud = this.config.get<string>('TELOS_ENVIOS_URL');
    const conta = this.config.get<string>('TELOS_ENVIOS_SERVICE_ACCOUNT');
    const request = context.switchToHttp().getRequest<Request>();
    const token = /^Bearer ([^\s,]+)$/i.exec(
      request.get('authorization') ?? '',
    )?.[1];
    if (!aud || !conta || !token) throw new UnauthorizedException();
    try {
      const ticket = await withDeadline(
        this.cliente.verifyIdToken({ idToken: token, audience: aud }),
        5_000,
      );
      const payload = ticket.getPayload();
      if (payload?.email_verified && payload.email === conta) return true;
    } catch {
      throw new UnauthorizedException();
    }
    throw new UnauthorizedException();
  }
}
