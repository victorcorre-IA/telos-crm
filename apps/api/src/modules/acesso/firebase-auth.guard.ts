import {
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { claimsFirebaseSchema, type ClaimsFirebase } from '@telos/contracts';
import type { Request } from 'express';
import type { Auth } from 'firebase-admin/auth';
import { DeadlineExceeded, withDeadline } from '../../infra/deadline.js';
import { FIREBASE_AUTH } from '../../infra/firebase.module.js';
import { PerfisRepository } from '../contas/index.js';

const PERMITE_SENHA_PROVISORIA = Symbol();
export const PermiteSenhaProvisoria = () =>
  SetMetadata(PERMITE_SENHA_PROVISORIA, true);

export type RequisicaoAutenticada = Request & {
  sessao: ClaimsFirebase;
  uid: string;
};

@Injectable()
export class FirebaseAuthGuard implements CanActivate {
  constructor(
    @Inject(FIREBASE_AUTH) private readonly auth: Auth,
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<RequisicaoAutenticada>();
    const token = /^Bearer ([^\s,]+)$/i.exec(
      request.get('authorization') ?? '',
    )?.[1];
    if (!token) throw new UnauthorizedException('Entre para continuar.');

    const identidade = await this.verificar(token);
    const claims = claimsFirebaseSchema.safeParse(identidade);
    if (!claims.success) throw new ForbiddenException('Acesso indisponível.');
    const sessao = claims.data;
    try {
      if (sessao.papel === 'equipeTelos') {
        const perfil = await withDeadline(
          this.perfis.buscarEquipeTelos(identidade.uid),
          5_000,
        );
        if (!perfil?.ativo)
          throw new ForbiddenException('Acesso indisponível.');
      } else {
        const perfil = await withDeadline(
          this.perfis.buscarAtendente(sessao.empresaId, identidade.uid),
          5_000,
        );
        if (
          !perfil?.ativo ||
          perfil.papel !== sessao.papel ||
          perfil.revisaoAcesso !== (sessao.revisaoAcesso ?? 0)
        )
          throw new ForbiddenException('Acesso indisponível.');
        sessao.trocarSenha ||= !perfil.primeiroAcessoEm;
      }
    } catch (erro) {
      if (erro instanceof ForbiddenException) throw erro;
      throw new ServiceUnavailableException(
        'Não foi possível conferir o acesso.',
      );
    }
    if (
      sessao.trocarSenha &&
      !this.reflector.get(PERMITE_SENHA_PROVISORIA, context.getHandler())
    ) {
      throw new ForbiddenException({
        codigo: 'SENHA_PROVISORIA',
        message: 'Troque a Senha provisória para continuar.',
      });
    }
    request.uid = identidade.uid;
    request.sessao = sessao;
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
