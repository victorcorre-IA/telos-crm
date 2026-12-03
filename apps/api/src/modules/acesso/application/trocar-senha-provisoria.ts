import { Inject, Injectable } from '@nestjs/common';
import type {
  ClaimsFirebase,
  TrocarSenhaProvisoria as DadosTroca,
} from '@telos/contracts';
import { withDeadline } from '../../../infra/deadline.js';
import { ContaSemPermissao, PerfisRepository } from '../../contas/index.js';
import { FirebaseContasClient } from '../infra/firebase-contas.client.js';
import { SincronizarConta } from './sincronizar-conta.js';

@Injectable()
export class TrocarSenhaProvisoria {
  constructor(
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(FirebaseContasClient) private readonly auth: FirebaseContasClient,
    @Inject(SincronizarConta) private readonly sincronizar: SincronizarConta,
  ) {}

  async executar(sessao: ClaimsFirebase, uid: string, entrada: DadosTroca) {
    if (sessao.papel === 'equipeTelos' || !sessao.trocarSenha)
      throw new ContaSemPermissao();
    const { empresaId } = sessao;
    const perfil = await withDeadline(
      this.perfis.buscarAtendente(empresaId, uid),
      5_000,
    );
    if (!perfil?.ativo) throw new ContaSemPermissao();
    const agora = new Date();
    const ate = new Date(agora.getTime() + 60_000);
    await withDeadline(
      this.perfis.reservarTroca(empresaId, uid, agora, ate),
      5_000,
    );

    try {
      await this.auth.confirmarSenha(uid, perfil.email, entrada.senhaAtual);
    } catch (erro) {
      // Nenhuma escrita no Firebase Auth foi iniciada se a verificação falhar.
      await withDeadline(
        this.perfis.finalizarTroca(empresaId, uid, ate),
        5_000,
      );
      throw erro;
    }

    // Em caso de timeout na atualização, a reserva expira para permitir uma nova tentativa.
    await this.auth.atualizarSenha(uid, entrada.novaSenha);
    await withDeadline(
      this.perfis.finalizarTroca(empresaId, uid, ate, new Date()),
      5_000,
    );
    await this.sincronizar.executar(empresaId, uid);
  }
}
