import { Inject, Injectable } from '@nestjs/common';
import type { MensagemRecebidaEvento } from '@telos/contracts';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';

@Injectable()
export class OutboxRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  registrarMensagemRecebida(
    transaction: Transaction,
    evento: MensagemRecebidaEvento,
  ) {
    transaction.create(
      this.firestore.collection('outbox').doc(evento.eventId),
      evento,
    );
  }
}
