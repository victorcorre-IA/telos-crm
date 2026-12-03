import type { z } from 'zod';
import { Inject, Injectable } from '@nestjs/common';
import {
  empresaSchema,
  membroEquipeTelosSchema,
  perfilAtendenteSchema,
  type PapelAtendente,
  type ConfigurarAtendente,
} from '@telos/contracts';
import {
  FieldValue,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import {
  ContaEmConflito,
  ContaNaoEncontrada,
  ContaSemPermissao,
} from '../domain/erros.js';

@Injectable()
export class PerfisRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  private empresa(empresaId: string) {
    return this.firestore.collection('empresas').doc(empresaId);
  }

  private atendente(empresaId: string, uid: string) {
    return this.empresa(empresaId).collection('atendentes').doc(uid);
  }

  async buscarEmpresa(empresaId: string, transaction: Transaction) {
    const doc = await transaction.get(this.empresa(empresaId));
    return doc.exists ? empresaSchema.parse(doc.data()) : null;
  }

  async registrarAssuncao(
    transaction: Transaction,
    empresaId: string,
    uid: string,
    anteriorId: string | null,
    papel: PapelAtendente,
    revisaoAcesso: number,
    agora: Date,
  ) {
    const ref = this.atendente(empresaId, uid);
    const anteriorRef =
      anteriorId && anteriorId !== uid
        ? this.atendente(empresaId, anteriorId)
        : null;
    const [doc, anterior] = await transaction.getAll(
      ref,
      ...(anteriorRef ? [anteriorRef] : []),
    );
    if (!doc.exists) throw new ContaSemPermissao();
    const perfil = perfilAtendenteSchema.parse(doc.data());
    if (
      !perfil.ativo ||
      !perfil.primeiroAcessoEm ||
      perfil.papel !== papel ||
      perfil.revisaoAcesso !== revisaoAcesso
    )
      throw new ContaSemPermissao();

    this.registrarAtribuicao(
      transaction,
      empresaId,
      uid,
      perfil.conversasAbertas,
      agora,
    );
    if (anterior?.exists) {
      const perfilAnterior = perfilAtendenteSchema.parse(anterior.data());
      transaction.update(anterior.ref, {
        conversasAbertas: Math.max(0, perfilAnterior.conversasAbertas - 1),
      });
    }
    return perfil.nome;
  }

  registrarAtribuicao(
    transaction: Transaction,
    empresaId: string,
    uid: string,
    conversasAbertas: number,
    agora: Date,
  ) {
    transaction.update(this.atendente(empresaId, uid), {
      conversasAbertas: conversasAbertas + 1,
      ultimaAtribuicaoEm: agora,
    });
  }

  async liberarConversa(
    transaction: Transaction,
    empresaId: string,
    uid: string,
  ) {
    const ref = this.atendente(empresaId, uid);
    const doc = await transaction.get(ref);
    if (!doc.exists) return;
    const { conversasAbertas } = perfilAtendenteSchema.parse(doc.data());
    transaction.update(ref, {
      conversasAbertas: Math.max(0, conversasAbertas - 1),
    });
  }

  async buscarAtendentesOnline(
    transaction: Transaction,
    empresaId: string,
    uids: Iterable<string>,
  ) {
    const referencias = Array.from(uids, (uid) =>
      this.atendente(empresaId, uid),
    );
    if (referencias.length === 0) return [];
    const documentos = await transaction.getAll(...referencias);
    return documentos.flatMap((doc) =>
      doc.exists
        ? [{ uid: doc.id, ...perfilAtendenteSchema.parse(doc.data()) }]
        : [],
    );
  }

  async configurarDistribuicao(
    empresaId: string,
    uid: string,
    configuracao: ConfigurarAtendente,
  ) {
    const ref = this.atendente(empresaId, uid);
    await this.firestore.runTransaction(async (transaction) => {
      const doc = await transaction.get(ref);
      if (!doc.exists) throw new ContaNaoEncontrada();
      perfilAtendenteSchema.parse(doc.data());
      transaction.update(ref, configuracao);
    });
  }

  async atualizarPlantao(
    empresaId: string,
    uid: string,
    plantao: boolean,
    papel: PapelAtendente,
    revisaoAcesso: number,
  ) {
    const ref = this.atendente(empresaId, uid);
    await this.firestore.runTransaction(async (transaction) => {
      const doc = await transaction.get(ref);
      if (!doc.exists) throw new ContaNaoEncontrada();
      const perfil = perfilAtendenteSchema.parse(doc.data());
      if (
        !perfil.ativo ||
        !perfil.primeiroAcessoEm ||
        perfil.papel !== papel ||
        perfil.revisaoAcesso !== revisaoAcesso
      )
        throw new ContaSemPermissao();
      transaction.update(ref, { plantao });
    });
  }

  async buscarEquipeTelos(uid: string) {
    const doc = await this.firestore.collection('equipeTelos').doc(uid).get();
    return doc.exists ? membroEquipeTelosSchema.parse(doc.data()) : null;
  }

  async buscarAtendente(
    empresaId: string,
    uid: string,
    transaction?: Transaction,
  ) {
    const ref = this.atendente(empresaId, uid);
    const doc = await (transaction ? transaction.get(ref) : ref.get());
    return doc.exists ? perfilAtendenteSchema.parse(doc.data()) : null;
  }

  async listarEmpresas(empresaId?: string) {
    if (empresaId) {
      const doc = await this.empresa(empresaId).get();
      return doc.exists
        ? [{ id: doc.id, nome: empresaSchema.parse(doc.data()).nome }]
        : [];
    }
    const snapshot = await this.firestore
      .collection('empresas')
      .orderBy('nome')
      .get();
    return snapshot.docs.map((doc) => ({
      id: doc.id,
      nome: empresaSchema.parse(doc.data()).nome,
    }));
  }

  async listarAtendentes(empresaId: string) {
    const snapshot = await this.empresa(empresaId)
      .collection('atendentes')
      .orderBy('nome')
      .get();
    return snapshot.docs.map((doc) => ({
      uid: doc.id,
      perfil: perfilAtendenteSchema.parse(doc.data()),
    }));
  }

  async garantirEmpresa(empresaId: string) {
    if (!(await this.empresa(empresaId).get()).exists)
      throw new ContaNaoEncontrada();
  }

  async criar(
    empresaId: string,
    uid: string,
    perfil: z.input<typeof perfilAtendenteSchema>,
    criadoPor: string,
    nomeEmpresa?: string,
  ) {
    const empresaRef = this.empresa(empresaId);
    const atendenteRef = this.atendente(empresaId, uid);
    return this.firestore.runTransaction(
      async (transaction) => {
        const [empresa, atendente] = await transaction.getAll(
          empresaRef,
          atendenteRef,
        );
        if (atendente.exists)
          return perfilAtendenteSchema.parse(atendente.data());
        if (!empresa.exists) {
          if (nomeEmpresa === undefined) throw new ContaNaoEncontrada();
          transaction.create(empresaRef, {
            nome: nomeEmpresa,
            fuso: 'America/Sao_Paulo',
            status: 'ativa',
          });
        }
        const criado = perfilAtendenteSchema.parse(perfil);
        transaction.create(atendenteRef, { ...criado, criadoPor });
        return criado;
      },
      { maxAttempts: 3 },
    );
  }

  async mudarPermissao(
    empresaId: string,
    uid: string,
    papel: PapelAtendente | undefined,
    apenasAtendente: boolean,
  ) {
    const ref = this.atendente(empresaId, uid);
    await this.firestore.runTransaction(
      async (transaction) => {
        const doc = await transaction.get(ref);
        if (!doc.exists) throw new ContaNaoEncontrada();
        const perfil = perfilAtendenteSchema.parse(doc.data());
        if (apenasAtendente && perfil.papel !== 'atendente')
          throw new ContaSemPermissao();
        if (papel) {
          if (!perfil.ativo) throw new ContaEmConflito();
          if (perfil.papel !== papel)
            transaction.update(ref, {
              papel,
              revisaoAcesso: perfil.revisaoAcesso + 1,
            });
        } else if (perfil.ativo) {
          transaction.update(ref, {
            ativo: false,
            revisaoAcesso: perfil.revisaoAcesso + 1,
          });
        }
      },
      { maxAttempts: 3 },
    );
  }

  async reservarTroca(empresaId: string, uid: string, agora: Date, ate: Date) {
    const ref = this.atendente(empresaId, uid);
    return this.firestore.runTransaction(
      async (transaction) => {
        const doc = await transaction.get(ref);
        if (!doc.exists) throw new ContaNaoEncontrada();
        const perfil = perfilAtendenteSchema.parse(doc.data());
        if (!perfil.ativo) throw new ContaSemPermissao();
        if (perfil.trocaSenhaAte && perfil.trocaSenhaAte > agora)
          throw new ContaEmConflito();
        transaction.update(ref, { trocaSenhaAte: ate });
      },
      { maxAttempts: 3 },
    );
  }

  async finalizarTroca(
    empresaId: string,
    uid: string,
    ate: Date,
    primeiroAcessoEm?: Date,
  ) {
    const ref = this.atendente(empresaId, uid);
    await this.firestore.runTransaction(
      async (transaction) => {
        const doc = await transaction.get(ref);
        if (!doc.exists) throw new ContaNaoEncontrada();
        const perfil = perfilAtendenteSchema.parse(doc.data());
        if (perfil.trocaSenhaAte?.getTime() !== ate.getTime())
          throw new ContaEmConflito();
        transaction.update(ref, {
          trocaSenhaAte: FieldValue.delete(),
          ...(primeiroAcessoEm &&
            !perfil.primeiroAcessoEm && { primeiroAcessoEm }),
        });
      },
      { maxAttempts: 3 },
    );
  }
}
