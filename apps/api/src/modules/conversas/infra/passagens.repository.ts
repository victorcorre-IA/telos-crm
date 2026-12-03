import { Inject, Injectable } from '@nestjs/common';
import {
  contatoSchema,
  conversaSchema,
  mensagemRecebidaSchema,
  type BriefingDaPassagem,
  type EnvioEvento,
  type PedidoDistribuicao,
  type PedidoPassagem,
} from '@telos/contracts';
import type { Firestore } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { OutboxRepository } from '../../eventos/index.js';
import { hashIds } from '../domain/ids.js';
import {
  avisoPassagem,
  decidirPassagem,
  silencioAteDevolverAoBot,
} from '../domain/passagem-para-humano.js';
import { FilaDeEnvio } from './fila-de-envio.js';

@Injectable()
export class PassagensRepository {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(FilaDeEnvio) private readonly filaDeEnvio: FilaDeEnvio,
  ) {}

  private conversa(pedido: PedidoPassagem) {
    return this.firestore.doc(
      `empresas/${pedido.empresaId}/conversas/${pedido.conversaId}`,
    );
  }

  async falasDoContato(
    pedido: PedidoPassagem,
  ): Promise<BriefingDaPassagem['falaDoContato']> {
    const mensagens = this.conversa(pedido).collection('mensagens');
    const docs = pedido.mensagemId
      ? [await mensagens.doc(pedido.mensagemId).get()]
      : pedido.turnoIaId
        ? (
            await mensagens
              .where('rajadaId', '==', pedido.turnoIaId)
              .orderBy('recebidaEm')
              .limitToLast(8)
              .get()
          ).docs
        : [];
    return docs.flatMap((doc) => {
      if (!doc.exists) return [];
      const { texto } = mensagemRecebidaSchema.parse(doc.data());
      return [
        {
          mensagemId: doc.id,
          texto: texto.slice(0, 2000),
          recortada: texto.length > 2000,
        },
      ];
    });
  }

  consumir(
    eventId: string,
    falas: BriefingDaPassagem['falaDoContato'],
    agora: Date,
  ) {
    return this.firestore.runTransaction(
      async (transaction) => {
        const pedido = await this.outbox.buscarTarefaIa(eventId, transaction);
        if (
          pedido?.tipo !== 'handoff.requested' ||
          pedido.iaDisponivelEm > agora
        )
          return null;

        const conversaRef = this.conversa(pedido);
        const contatoRef = this.firestore.doc(
          `empresas/${pedido.empresaId}/contatos/${pedido.contatoId}`,
        );
        const [conversaDoc, contatoDoc] = await transaction.getAll(
          conversaRef,
          contatoRef,
        );
        if (!conversaDoc.exists || !contatoDoc.exists) {
          this.outbox.concluirTurnoIa(transaction, eventId);
          return null;
        }
        const conversa = conversaSchema.parse(conversaDoc.data());
        const contato = contatoSchema.parse(contatoDoc.data());
        const decisao = decidirPassagem(conversa, pedido, contato);
        if (!decisao || conversa.contatoId !== pedido.contatoId) {
          this.outbox.concluirTurnoIa(transaction, eventId);
          return null;
        }

        const briefingDaPassagem: BriefingDaPassagem = {
          passagemId: eventId,
          ocorridaEm: agora,
          motivo: pedido.motivo,
          falaDoContato: falas,
          leituraIa: pedido.leituraIa,
        };
        const distribuicao: PedidoDistribuicao | null =
          decisao.solicitarDistribuicao
            ? {
                tipo: 'handoff.distribution.requested',
                eventId: hashIds('handoff.distribution.requested', eventId),
                traceId: pedido.traceId,
                empresaId: pedido.empresaId,
                conversaId: pedido.conversaId,
                contatoId: pedido.contatoId,
                revisao: pedido.revisao,
                ocorridoEm: agora,
                distribuicaoPendenteEm: agora,
                tentativa: 0,
                somenteRodizio: false,
              }
            : null;

        transaction.update(contatoRef, { forcaHumano: true });
        transaction.update(conversaRef, {
          estado: decisao.estado,
          passagemPendenteId: null,
          passagemId: eventId,
          silenciadaAte: silencioAteDevolverAoBot,
          ...(distribuicao && {
            distribuicaoSolicitadaNaRevisao: pedido.revisao,
            distribuicaoPedidoId: distribuicao.eventId,
            semElegivelEm: null,
          }),
        });
        transaction.set(
          conversaRef
            .collection('atendimentos')
            .doc(conversa.atendimentoAtualId),
          { briefingDaPassagem },
          { merge: true },
        );

        const aviso: EnvioEvento | null = decisao.avisar
          ? this.filaDeEnvio.registrar(transaction, {
              ...pedido,
              linhaId: conversa.linhaId,
              atendimentoId: conversa.atendimentoAtualId,
              mensagemId: hashIds('avisoDaPassagem', eventId),
              texto: avisoPassagem,
              ocorridoEm: agora,
              origemAutomatica: {
                tipo: 'passagemParaHumano',
                passagemId: eventId,
              },
            })
          : null;
        if (distribuicao) this.outbox.registrar(transaction, distribuicao);
        this.outbox.concluirTurnoIa(transaction, eventId);
        return { aviso, distribuicao };
      },
      { maxAttempts: 5 },
    );
  }
}
