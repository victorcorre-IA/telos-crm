import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  contatoSchema,
  conversaSchema,
  type Contato,
  type MensagemRecebida,
  type MensagemRecebidaEvento,
  type PedidoPassagem,
} from '@telos/contracts';
import type { Firestore } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { OutboxRepository } from '../../eventos/index.js';
import { RajadasRepository } from '../../ia/index.js';
import { hashIds } from '../domain/ids.js';
import { receberMensagem } from '../domain/receber-mensagem.js';
import { PrazoDevolucao } from './prazo-devolucao.js';

type Recebimento = {
  empresaId: string;
  linhaId: string;
  contatoId: string;
  conversaId: string;
  mensagemId: string;
  eventId: string;
  traceId: string;
  contatoNovo: Contato;
  mensagem: Omit<MensagemRecebida, 'atendimentoId'>;
  optOutAmbiguo: boolean;
};

@Injectable()
export class ConversasRepository {
  private readonly logger = new Logger(ConversasRepository.name);

  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(PrazoDevolucao) private readonly prazoDevolucao: PrazoDevolucao,
    @Inject(RajadasRepository) private readonly rajadas: RajadasRepository,
  ) {}

  async registrarRecebimento(recebimento: Recebimento) {
    const {
      empresaId,
      linhaId,
      contatoId,
      conversaId,
      mensagemId,
      eventId,
      traceId,
      contatoNovo,
      mensagem,
      optOutAmbiguo,
    } = recebimento;
    const empresaRef = this.firestore.collection('empresas').doc(empresaId);
    const contatoRef = empresaRef.collection('contatos').doc(contatoId);
    const conversaRef = empresaRef.collection('conversas').doc(conversaId);
    const mensagemRef = conversaRef.collection('mensagens').doc(mensagemId);
    try {
      return await this.firestore.runTransaction(
        async (transaction) => {
          const [mensagemDoc, contatoDoc, conversaDoc] =
            await transaction.getAll(mensagemRef, contatoRef, conversaRef);
          if (mensagemDoc.exists) return;

          const contato = contatoDoc.exists
            ? contatoSchema.parse(contatoDoc.data())
            : contatoNovo;
          const atual = conversaDoc.exists
            ? conversaSchema.parse(conversaDoc.data())
            : null;
          const revisaoAoAbrir = atual ? atual.revisao + 1 : 0;
          const atendimento = receberMensagem(atual, {
            atendimentoId: hashIds(conversaId, revisaoAoAbrir),
            ultimaMensagem: {
              mensagemId,
              texto: mensagem.texto.slice(0, 240),
              enviadaEm: mensagem.enviadaEm,
            },
          });

          const optOut = contato.optOut || contatoNovo.optOut;
          const ia =
            atendimento.donoId === null
              ? await this.rajadas.configuracao(transaction, empresaId)
              : null;
          if (
            !atual &&
            ia?.enviosAtivos &&
            !optOut &&
            !optOutAmbiguo &&
            !contato.forcaHumano &&
            !contato.bloqueado
          )
            atendimento.estado = 'iaAtendendo';
          if (
            atendimento.estado === 'iaAtendendo' &&
            (!ia?.enviosAtivos ||
              optOut ||
              optOutAmbiguo ||
              contato.forcaHumano ||
              contato.bloqueado)
          )
            atendimento.estado = 'aguardandoHumano';

          const passagem: PedidoPassagem | null =
            (optOutAmbiguo || (optOut && atual?.estado === 'iaAtendendo')) &&
            (atual?.revisao !== atendimento.revisao ||
              !atual.passagemPendenteId)
              ? {
                  tipo: 'handoff.requested',
                  eventId: hashIds('handoff.requested', eventId),
                  traceId,
                  empresaId,
                  conversaId,
                  contatoId,
                  mensagemId,
                  revisao: atendimento.revisao,
                  ocorridoEm: mensagem.recebidaEm,
                  iaDisponivelEm: mensagem.recebidaEm,
                  motivo: optOut ? 'optOutInequivoco' : 'optOutAmbiguo',
                  leituraIa: null,
                }
              : null;
          const solicitarDistribuicao =
            !passagem &&
            !atual?.passagemPendenteId &&
            atendimento.estado === 'aguardandoHumano' &&
            atendimento.donoId === null &&
            (atual?.estado === 'iaAtendendo' ||
              atual?.distribuicaoSolicitadaNaRevisao !== atendimento.revisao ||
              atual.distribuicaoPedidoId === undefined);
          const rajada =
            ia &&
            atendimento.donoId === null &&
            !passagem &&
            !atual?.passagemPendenteId &&
            !contato.forcaHumano
              ? await this.rajadas.registrar(transaction, {
                  eventId,
                  traceId,
                  empresaId,
                  conversaId,
                  contatoId,
                  revisao: atendimento.revisao,
                  ocorridoEm: mensagem.recebidaEm,
                  ...(atual?.geracaoBotId && {
                    geracaoBotId: atual.geracaoBotId,
                  }),
                })
              : null;
          const prazo =
            !optOut &&
            atendimento.estado === 'comAtendente' &&
            atendimento.donoId &&
            !atual?.devolucaoPendenteId
              ? this.prazoDevolucao.registrar(
                  transaction,
                  {
                    eventId,
                    traceId,
                    empresaId,
                    conversaId,
                    contatoId,
                    donoId: atendimento.donoId,
                    revisao: atendimento.revisao,
                    ocorridoEm: mensagem.recebidaEm,
                  },
                  {
                    aguardandoDesde: atendimento.aguardandoDesde,
                    devolucoes: atual?.devolucoes,
                  },
                )
              : null;
          if (!contatoDoc.exists) transaction.create(contatoRef, contato);
          else if (contatoNovo.optOut && !contato.optOut)
            transaction.update(contatoRef, { optOut: true });
          if (contatoNovo.optOut && (!contatoDoc.exists || !contato.optOut)) {
            this.outbox.registrar(transaction, {
              tipo: 'contact.opted_out',
              eventId: hashIds('contact.opted_out', eventId),
              traceId,
              empresaId,
              contatoId,
              conversaId,
              ocorridoEm: mensagem.recebidaEm,
            });
          }
          if (atendimento.atendimentoAtualId !== atual?.atendimentoAtualId) {
            transaction.create(
              conversaRef
                .collection('atendimentos')
                .doc(atendimento.atendimentoAtualId),
              {
                abertoEm: mensagem.enviadaEm,
              },
            );
          }
          transaction.set(
            conversaRef,
            {
              ...atendimento,
              ...(atual?.revisao !== atendimento.revisao && {
                turnoIa: null,
                passagemId: null,
                passagemPendenteId: null,
              }),
              ...(passagem && { passagemPendenteId: passagem.eventId }),
              ...(rajada && { turnoIa: rajada.resumo }),
              ...(atendimento.donoId === null && {
                donoNome: null,
                criterioDistribuicao: null,
                devolucaoPendenteId: null,
              }),
              ...(optOut && { devolucaoPendenteId: null }),
              ...(prazo && { devolucaoPendenteId: prazo.eventId }),
              ...(solicitarDistribuicao && {
                distribuicaoSolicitadaNaRevisao: atendimento.revisao,
                distribuicaoPedidoId: eventId,
                semElegivelEm: null,
              }),
              contatoId,
              contatoNome: contato.nome,
              linhaId,
            },
            { merge: true },
          );
          transaction.create(mensagemRef, {
            ...mensagem,
            atendimentoId: atendimento.atendimentoAtualId,
            ...(rajada && { rajadaId: rajada.resumo.rajadaId }),
          });
          const evento: MensagemRecebidaEvento = {
            tipo: 'message.received',
            eventId,
            traceId,
            empresaId,
            linhaId,
            contatoId,
            conversaId,
            mensagemId,
            revisao: atendimento.revisao,
            ocorridoEm: mensagem.recebidaEm,
            ...(solicitarDistribuicao && {
              distribuicaoPendenteEm: mensagem.recebidaEm,
            }),
          };
          this.outbox.registrarMensagemRecebida(transaction, evento);
          if (passagem) this.outbox.registrar(transaction, passagem);
          const distribuicao = evento.distribuicaoPendenteEm
            ? {
                ...evento,
                distribuicaoPendenteEm: evento.distribuicaoPendenteEm,
              }
            : prazo;
          return { distribuicao, ia: passagem ?? rajada?.pedido };
        },
        { maxAttempts: 3 },
      );
    } catch (error) {
      this.logger.warn({
        evento: 'mensagem.recebida.persistencia',
        traceId,
        empresaId,
      });
      throw error;
    }
  }
}
