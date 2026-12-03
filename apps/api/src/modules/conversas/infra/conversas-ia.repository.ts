import { Inject, Injectable } from '@nestjs/common';
import {
  contatoSchema,
  conversaSchema,
  empresaSchema,
  mensagemRecebidaSchema,
  type PedidoTurnoIa,
  type TurnoIaResumo,
  type MensagemContextoIa,
} from '@telos/contracts';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';

@Injectable()
export class ConversasIaRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  private conversa({ empresaId, conversaId }: PedidoTurnoIa) {
    return this.firestore.doc(`empresas/${empresaId}/conversas/${conversaId}`);
  }

  async buscar(transaction: Transaction, pedido: PedidoTurnoIa) {
    const empresaRef = this.firestore.doc('empresas/' + pedido.empresaId);
    const [empresa, conversa, contato] = await transaction.getAll(
      empresaRef,
      this.conversa(pedido),
      empresaRef.collection('contatos').doc(pedido.contatoId),
    );
    if (!empresa.exists || !conversa.exists || !contato.exists) return null;
    return {
      empresa: empresaSchema.parse(empresa.data()),
      conversa: conversaSchema.parse(conversa.data()),
      contato: contatoSchema.parse(contato.data()),
    };
  }

  publicarResumo(
    transaction: Transaction,
    pedido: PedidoTurnoIa,
    estado: TurnoIaResumo['estado'],
  ) {
    transaction.update(this.conversa(pedido), {
      turnoIa: {
        rajadaId: pedido.eventId,
        mensagens: pedido.mensagens,
        estado,
      },
    });
  }

  async contextoDaRajada(pedido: PedidoTurnoIa): Promise<MensagemContextoIa[]> {
    const pagina = await this.conversa(pedido)
      .collection('mensagens')
      .where('rajadaId', '==', pedido.eventId)
      .orderBy('recebidaEm')
      .limitToLast(30)
      .get();
    return pagina.docs.map((doc) => {
      const { texto } = mensagemRecebidaSchema.parse(doc.data());
      return { papel: 'contato', texto: texto.trim().slice(0, 1200) };
    });
  }
}
