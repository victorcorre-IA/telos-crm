import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CriarAtendente, PerfilAtendente } from '@telos/contracts';
import type { Auth, UserRecord } from 'firebase-admin/auth';
import { z } from 'zod';
import { withDeadline } from '../../../infra/deadline.js';
import { FIREBASE_AUTH } from '../../../infra/firebase.module.js';
import { ContaEmConflito } from '../../contas/index.js';

export class CredencialInvalida extends Error {}

@Injectable()
export class FirebaseContasClient {
  constructor(
    @Inject(FIREBASE_AUTH) private readonly auth: Auth,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async criarIdentidade(uid: string, entrada: CriarAtendente) {
    try {
      return await withDeadline(
        this.auth.createUser({
          uid,
          email: entrada.email,
          displayName: entrada.nome,
          password: entrada.senhaProvisoria,
          disabled: true,
        }),
        5_000,
      );
    } catch (erro) {
      const resultado = z.object({ code: z.string() }).safeParse(erro);
      if (
        !resultado.success ||
        !['auth/uid-already-exists', 'auth/email-already-exists'].includes(
          resultado.data.code,
        )
      )
        throw erro;
      const existente = await withDeadline(
        this.auth.getUserByEmail(entrada.email),
        5_000,
      ).catch((falha: unknown) => {
        if (
          z.object({ code: z.literal('auth/user-not-found') }).safeParse(falha)
            .success
        )
          throw new ContaEmConflito();
        throw falha;
      });
      if (existente.uid !== uid) throw new ContaEmConflito();
      return existente;
    }
  }

  async confirmarSenha(uid: string, email: string, password: string) {
    const host = this.config.get<string>('FIREBASE_AUTH_EMULATOR_HOST');
    const key = this.config.getOrThrow<string>('FIREBASE_WEB_API_KEY');
    const base = host
      ? `http://${host}/identitytoolkit.googleapis.com`
      : 'https://identitytoolkit.googleapis.com';
    const url = new URL(`${base}/v1/accounts:signInWithPassword`);
    url.searchParams.set('key', key);
    const resposta = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
      signal: AbortSignal.timeout(5_000),
    });
    if (resposta.status === 400 || resposta.status === 401)
      throw new CredencialInvalida();
    if (!resposta.ok) throw new Error('Firebase Auth indisponível.');
    const { localId } = z
      .object({ localId: z.string() })
      .parse(await resposta.json());
    if (localId !== uid) throw new CredencialInvalida();
  }

  async atualizarSenha(uid: string, password: string) {
    await withDeadline(this.auth.updateUser(uid, { password }), 5_000);
  }

  async sincronizar(
    uid: string,
    empresaId: string,
    perfil: PerfilAtendente,
    revogar = false,
  ) {
    const claims = {
      empresaId,
      papel: perfil.papel,
      trocarSenha: !perfil.primeiroAcessoEm,
      ...(perfil.revisaoAcesso > 0 && { revisaoAcesso: perfil.revisaoAcesso }),
    };
    const usuario: UserRecord = await withDeadline(
      this.auth.getUser(uid),
      5_000,
    );
    const suspender = !usuario.disabled && (!perfil.ativo || revogar);
    if (suspender)
      await withDeadline(this.auth.updateUser(uid, { disabled: true }), 5_000);
    const atuais = usuario.customClaims;
    if (
      atuais?.empresaId !== empresaId ||
      atuais.papel !== claims.papel ||
      atuais.trocarSenha !== claims.trocarSenha ||
      (atuais.revisaoAcesso ?? 0) !== perfil.revisaoAcesso
    ) {
      await withDeadline(this.auth.setCustomUserClaims(uid, claims), 5_000);
    }
    if (revogar) await withDeadline(this.auth.revokeRefreshTokens(uid), 5_000);
    if (perfil.ativo && (usuario.disabled || suspender))
      await withDeadline(this.auth.updateUser(uid, { disabled: false }), 5_000);
  }
}
