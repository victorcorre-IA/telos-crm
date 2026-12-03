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
  | 'geracaoBotId'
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

  async configuracao(transaction: Transaction, empresaId: string) {
    if (!this.config.get<boolean>('TELOS_TURNOS_IA')) return null;
    const empresa = await transaction.get(
      this.firestore.doc('empresas/' + empresaId),
    );
    const configuracao = empresaSchema.safeParse(empresa.data());
    if (
      !configuracao.success ||
      configuracao.data.status !== 'ativa' ||
      configuracao.data.ia?.turnosAtivos !== true
    )
      return null;
    return configuracao.data.ia;
  }

  async registrar(transaction: Transaction, recebimento: Recebimento) {
    const ref = this.ref(recebimento);
    const rajada = await transaction.get(ref);
    const anterior = rajada.exists ? rajadaSchema.parse(rajada.data()) : null;
    const atual =
      anterior?.geracaoBotId === recebimento.geracaoBotId ? anterior : null;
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
      ...(recebimento.geracaoBotId && {
        geracaoBotId: recebimento.geracaoBotId,
      }),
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
