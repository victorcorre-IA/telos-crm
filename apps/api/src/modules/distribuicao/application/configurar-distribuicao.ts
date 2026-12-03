import { Inject, Injectable } from '@nestjs/common';
import type { ClaimsFirebase, ConfigurarAtendente } from '@telos/contracts';
import { withDeadline } from '../../../infra/deadline.js';
import {
  ContaNaoEncontrada,
  ContaSemPermissao,
  PerfisRepository,
} from '../../contas/index.js';
import { ConversasDistribuicaoRepository } from '../../conversas/index.js';
import { presente } from '../domain/distribuir.js';
import { DistribuicaoRepository } from '../infra/distribuicao.repository.js';
import { PresencaRepository } from '../infra/presenca.repository.js';

function empresaDoGestor(sessao: ClaimsFirebase) {
  if (sessao.papel !== 'gestor') throw new ContaSemPermissao();
  return sessao.empresaId;
}

@Injectable()
export class ConfigurarDistribuicao {
  constructor(
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(ConversasDistribuicaoRepository)
    private readonly conversas: ConversasDistribuicaoRepository,
    @Inject(DistribuicaoRepository)
    private readonly distribuicao: DistribuicaoRepository,
    @Inject(PresencaRepository) private readonly presenca: PresencaRepository,
  ) {}

  async atendentes(sessao: ClaimsFirebase) {
    const empresaId = empresaDoGestor(sessao);
    const [perfis, presencas] = await Promise.all([
      withDeadline(this.perfis.listarAtendentes(empresaId), 5_000),
      this.presenca.consultar(empresaId),
    ]);
    return perfis.map(({ uid, perfil }) => ({
      uid,
      nome: perfil.nome,
      ativo: perfil.ativo,
      plantao: perfil.plantao,
      capacidade: perfil.capacidade,
      jornada: perfil.jornada,
      conversasAbertas: perfil.conversasAbertas,
      online: perfil.ativo && presente(presencas, uid, perfil.revisaoAcesso),
    }));
  }

  carteira(sessao: ClaimsFirebase, somenteLeads: boolean, antes?: string) {
    return withDeadline(
      this.conversas.carteira(empresaDoGestor(sessao), somenteLeads, antes),
      5_000,
    );
  }

  transferir(
    sessao: ClaimsFirebase,
    contatoId: string,
    donoCarteiraId: string | null,
  ) {
    return withDeadline(
      this.distribuicao.transferirCarteira(
        empresaDoGestor(sessao),
        contatoId,
        donoCarteiraId,
      ),
      5_000,
    );
  }

  configurar(
    sessao: ClaimsFirebase,
    uid: string,
    configuracao: ConfigurarAtendente,
  ) {
    return withDeadline(
      this.perfis.configurarDistribuicao(
        empresaDoGestor(sessao),
        uid,
        configuracao,
      ),
      5_000,
    );
  }

  async meuPlantao(sessao: ClaimsFirebase, uid: string) {
    if (sessao.papel === 'equipeTelos') throw new ContaSemPermissao();
    const perfil = await withDeadline(
      this.perfis.buscarAtendente(sessao.empresaId, uid),
      5_000,
    );
    if (!perfil) throw new ContaNaoEncontrada();
    return { plantao: perfil.plantao };
  }

  atualizarPlantao(sessao: ClaimsFirebase, uid: string, plantao: boolean) {
    if (sessao.papel === 'equipeTelos') throw new ContaSemPermissao();
    return withDeadline(
      this.perfis.atualizarPlantao(
        sessao.empresaId,
        uid,
        plantao,
        sessao.papel,
        sessao.revisaoAcesso ?? 0,
      ),
      5_000,
    );
  }
}
