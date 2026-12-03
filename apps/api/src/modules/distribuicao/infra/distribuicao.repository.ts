import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ResultadoDistribuicao } from '@telos/contracts';
import type { Firestore } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { ConversasDistribuicaoRepository } from '../../conversas/index.js';
import { ContaNaoEncontrada, PerfisRepository } from '../../contas/index.js';
import { OutboxRepository } from '../../eventos/index.js';
import { decidirDistribuicao, type Presencas } from '../domain/distribuir.js';

@Injectable()
export class DistribuicaoRepository {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(ConversasDistribuicaoRepository)
    private readonly conversas: ConversasDistribuicaoRepository,
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
  ) {}

  async consumir(eventId: string, presencas: Presencas, agora: Date) {
    return this.firestore.runTransaction(
      async (transaction): Promise<ResultadoDistribuicao> => {
        const evento = await this.outbox.buscarPedidoDistribuicao(
          eventId,
          transaction,
        );
        if (!evento) return { resultado: 'ignorada' };
        const contato = await this.conversas.buscarNaFila(transaction, evento);
        if (!contato) {
          this.outbox.concluirDistribuicao(
            transaction,
            evento,
            { resultado: 'ignorada' },
            agora,
          );
          return { resultado: 'ignorada' };
        }

        const empresa = await this.perfis.buscarEmpresa(
          evento.empresaId,
          transaction,
        );
        if (!empresa) throw new ContaNaoEncontrada();
        const online = await this.perfis.buscarAtendentesOnline(
          transaction,
          evento.empresaId,
          presencas.keys(),
        );
        const decisao = decidirDistribuicao(
          contato.donoCarteiraId,
          online,
          presencas,
          agora,
          empresa.fuso,
        );
        const destino =
          decisao && online.find(({ uid }) => uid === decisao.uid);
        if (!decisao || !destino) {
          this.outbox.concluirDistribuicao(
            transaction,
            evento,
            { resultado: 'fila' },
            agora,
          );
          return { resultado: 'fila' };
        }

        this.conversas.atribuir(transaction, evento, {
          ...decisao,
          nome: destino.nome,
        });
        this.perfis.registrarAtribuicao(
          transaction,
          evento.empresaId,
          destino.uid,
          destino.conversasAbertas,
          agora,
        );
        this.outbox.registrar(transaction, {
          tipo: 'conversation.assigned',
          eventId: randomUUID(),
          traceId: evento.traceId,
          empresaId: evento.empresaId,
          conversaId: evento.conversaId,
          contatoId: evento.contatoId,
          donoId: destino.uid,
          revisao: evento.revisao,
          ocorridoEm: agora,
        });
        const resultado = { resultado: 'atribuida' as const, ...decisao };
        this.outbox.concluirDistribuicao(transaction, evento, resultado, agora);
        return resultado;
      },
      { maxAttempts: 5 },
    );
  }

  async transferirCarteira(
    empresaId: string,
    contatoId: string,
    donoCarteiraId: string | null,
  ) {
    await this.firestore.runTransaction(
      async (transaction) => {
        if (donoCarteiraId) {
          const perfil = await this.perfis.buscarAtendente(
            empresaId,
            donoCarteiraId,
            transaction,
          );
          if (!perfil?.ativo) throw new ContaNaoEncontrada();
        }
        await this.conversas.transferir(
          transaction,
          empresaId,
          contatoId,
          donoCarteiraId,
        );
      },
      { maxAttempts: 5 },
    );
  }
}
