import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  ClaimsFirebase,
  CriarAtendente,
  CriarEmpresa,
  PapelAtendente,
  PerfilAtendente,
} from '@telos/contracts';
import { withDeadline } from '../../../infra/deadline.js';
import { FirebaseContasClient, SincronizarConta } from '../../acesso/index.js';
import { ContaEmConflito, ContaSemPermissao } from '../domain/erros.js';
import { PerfisRepository } from '../infra/perfis.repository.js';

function idDeterministico(...partes: string[]) {
  return createHash('sha256').update(JSON.stringify(partes)).digest('hex');
}

function mostrarConta(uid: string, perfil: PerfilAtendente) {
  const { nome, email, papel, ativo, primeiroAcessoEm } = perfil;
  return { uid, nome, email, papel, ativo, trocarSenha: !primeiroAcessoEm };
}

@Injectable()
export class ContasService {
  constructor(
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(FirebaseContasClient) private readonly auth: FirebaseContasClient,
    @Inject(SincronizarConta) private readonly sincronizar: SincronizarConta,
  ) {}

  async criarEmpresa(
    sessao: ClaimsFirebase,
    autor: string,
    entrada: CriarEmpresa,
  ) {
    if (sessao.papel !== 'equipeTelos') throw new ContaSemPermissao();
    const empresaId =
      'empresa-' + idDeterministico('empresa', entrada.gestor.email);
    const gestor = await this.criar(
      empresaId,
      autor,
      entrada.gestor,
      'gestor',
      entrada.nome,
    );
    return { empresaId, gestor };
  }

  async criarAtendente(
    sessao: ClaimsFirebase,
    autor: string,
    empresaId: string,
    entrada: CriarAtendente,
  ) {
    this.exigirGestao(sessao, empresaId);
    await withDeadline(this.perfis.garantirEmpresa(empresaId), 5_000);
    return this.criar(empresaId, autor, entrada, 'atendente');
  }

  async listarEmpresas(sessao: ClaimsFirebase) {
    if (sessao.papel === 'atendente') throw new ContaSemPermissao();
    return withDeadline(
      this.perfis.listarEmpresas(
        sessao.papel === 'gestor' ? sessao.empresaId : undefined,
      ),
      5_000,
    );
  }

  async listarAtendentes(sessao: ClaimsFirebase, empresaId: string) {
    this.exigirGestao(sessao, empresaId);
    const perfis = await withDeadline(
      this.perfis.listarAtendentes(empresaId),
      5_000,
    );
    return perfis.map(({ uid, perfil }) => mostrarConta(uid, perfil));
  }

  async desativar(sessao: ClaimsFirebase, empresaId: string, uid: string) {
    this.exigirGestao(sessao, empresaId);
    await withDeadline(
      this.perfis.mudarPermissao(
        empresaId,
        uid,
        undefined,
        sessao.papel === 'gestor',
      ),
      5_000,
    );
    await this.sincronizar.executar(empresaId, uid, true);
  }

  async mudarPapel(
    sessao: ClaimsFirebase,
    empresaId: string,
    uid: string,
    papel: PapelAtendente,
  ) {
    if (sessao.papel !== 'equipeTelos') throw new ContaSemPermissao();
    await withDeadline(
      this.perfis.mudarPermissao(empresaId, uid, papel, false),
      5_000,
    );
    await this.sincronizar.executar(empresaId, uid, true);
  }

  private exigirGestao(sessao: ClaimsFirebase, empresaId: string) {
    if (sessao.papel === 'equipeTelos') return;
    if (sessao.papel !== 'gestor' || sessao.empresaId !== empresaId)
      throw new ContaSemPermissao();
  }

  private async criar(
    empresaId: string,
    autor: string,
    entrada: CriarAtendente,
    papel: PapelAtendente,
    nomeEmpresa?: string,
  ) {
    const uid = 'conta-' + idDeterministico('conta', empresaId, entrada.email);
    await this.auth.criarIdentidade(uid, entrada);
    const perfil = await withDeadline(
      this.perfis.criar(
        empresaId,
        uid,
        {
          nome: entrada.nome,
          email: entrada.email,
          ativo: true,
          papel,
          primeiroAcessoEm: null,
          conversasAbertas: 0,
          revisaoAcesso: 0,
        },
        autor,
        nomeEmpresa,
      ),
      5_000,
    );
    if (!perfil.ativo) throw new ContaEmConflito();
    return mostrarConta(uid, await this.sincronizar.executar(empresaId, uid));
  }
}
