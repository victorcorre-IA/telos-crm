import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  empresaSchema,
  rajadaSchema,
  type PedidoTurnoIa,
  type TurnoIaResumo,
} from '@telos/contracts';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { OutboxRepository } from '../../eventos/index.js';
import { janelaDaRajada } from '../domain/rajada.js';

type Recebimento = Pick<
  PedidoTurnoIa,
  | 'eventId'
  | 'traceId'
  | 'empresaId'
  | 'conversaId'
  | 'contatoId'
  | 'revisao'
  | 'ocorridoEm'
>;

@Injectable()
export class RajadasRepository {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  private ref({
    empresaId,
    conversaId,
  }: Pick<Recebimento, 'empresaId' | 'conversaId'>) {
    return this.firestore.doc(
      `empresas/${empresaId}/conversas/${conversaId}/controle/rajada`,
    );
  }

  async registrar(transaction: Transaction, recebimento: Recebimento) {
    if (!this.config.get<boolean>('TELOS_TURNOS_IA')) return null;
    const ref = this.ref(recebimento);
    const [empresa, rajada] = await transaction.getAll(
      this.firestore.doc('empresas/' + recebimento.empresaId),
      ref,
    );
    const configuracao = empresaSchema.safeParse(empresa.data());
    if (
      !configuracao.success ||
      configuracao.data.status !== 'ativa' ||
      configuracao.data.ia?.turnosAtivos !== true
    )
      return null;

    const atual = rajada.exists ? rajadaSchema.parse(rajada.data()) : null;
    const { abertaEm, fechaEm, continua } = janelaDaRajada(
      atual,
      recebimento.revisao,
      recebimento.ocorridoEm,
    );
    const controle = {
      eventId: continua && atual ? atual.eventId : 'ia_' + recebimento.eventId,
      abertaEm,
      fechaEm,
      revisao: recebimento.revisao,
      mensagens: continua && atual ? atual.mensagens + 1 : 1,
    };
    const pedido: PedidoTurnoIa = {
      ...recebimento,
      ...controle,
      tipo: 'ai.turn.requested',
      iaDisponivelEm: fechaEm,
    };
    transaction.set(ref, controle);
    if (continua) this.outbox.estenderRajada(transaction, pedido);
    else this.outbox.registrar(transaction, pedido);
    const resumo: TurnoIaResumo = {
      rajadaId: controle.eventId,
      mensagens: controle.mensagens,
      estado: 'rajadaAberta',
    };
    return { resumo, pedido: continua ? null : pedido };
  }

  async buscar(transaction: Transaction, pedido: PedidoTurnoIa) {
    const doc = await transaction.get(this.ref(pedido));
    return doc.exists ? rajadaSchema.parse(doc.data()) : null;
  }

  fechar(transaction: Transaction, pedido: PedidoTurnoIa) {
    transaction.delete(this.ref(pedido));
  }
}
