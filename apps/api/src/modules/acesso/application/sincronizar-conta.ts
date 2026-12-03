import { Inject, Injectable } from '@nestjs/common';
import { withDeadline } from '../../../infra/deadline.js';
import {
  ContaEmConflito,
  ContaNaoEncontrada,
  PerfisRepository,
} from '../../contas/index.js';
import { FirebaseContasClient } from '../infra/firebase-contas.client.js';

@Injectable()
export class SincronizarConta {
  constructor(
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(FirebaseContasClient) private readonly auth: FirebaseContasClient,
  ) {}

  async executar(empresaId: string, uid: string, revogar = false) {
    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
      const perfil = await withDeadline(
        this.perfis.buscarAtendente(empresaId, uid),
        5_000,
      );
      if (!perfil) throw new ContaNaoEncontrada();
      await this.auth.sincronizar(uid, empresaId, perfil, revogar);
      const atual = await withDeadline(
        this.perfis.buscarAtendente(empresaId, uid),
        5_000,
      );
      if (
        atual &&
        atual.ativo === perfil.ativo &&
        atual.papel === perfil.papel &&
        atual.revisaoAcesso === perfil.revisaoAcesso &&
        Boolean(atual.primeiroAcessoEm) === Boolean(perfil.primeiroAcessoEm)
      )
        return atual;
    }
    throw new ContaEmConflito();
  }
}
