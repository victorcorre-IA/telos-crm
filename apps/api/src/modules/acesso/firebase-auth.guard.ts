import {
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { claimsFirebaseSchema, type ClaimsFirebase } from '@telos/contracts';
import type { Request } from 'express';
import type { Auth } from 'firebase-admin/auth';
import { DeadlineExceeded, withDeadline } from '../../infra/deadline.js';
import { FIREBASE_AUTH } from '../../infra/firebase.module.js';

export type RequisicaoAutenticada = Request & { sessao?: ClaimsFirebase };

@Injectable()
export class FirebaseAuthGuard implements CanActivate {
  constructor(@Inject(FIREBASE_AUTH) private readonly auth: Auth) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<RequisicaoAutenticada>();
    const token = /^Bearer ([^\s,]+)$/i.exec(
      request.get('authorization') ?? '',
    )?.[1];
    if (!token) throw new UnauthorizedException('Entre para continuar.');

    const claims = claimsFirebaseSchema.safeParse(await this.verificar(token));
    if (!claims.success) throw new ForbiddenException('Acesso indisponível.');
    if (claims.data.trocarSenha)
      throw new ForbiddenException('Troque a Senha provisória para continuar.');

    request.sessao = claims.data;
    return true;
  }

  private async verificar(token: string) {
    try {
      return await withDeadline(this.auth.verifyIdToken(token, true), 5_000);
    } catch (error) {
      if (error instanceof DeadlineExceeded)
        throw new ServiceUnavailableException('Firebase Auth indisponível.');
      throw new UnauthorizedException('Entre para continuar.');
    }
  }
}
