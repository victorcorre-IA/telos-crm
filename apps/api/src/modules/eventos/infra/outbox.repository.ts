import { Inject, Injectable } from '@nestjs/common';
import {
  envioEventoSchema,
  type EnvioEvento,
  type EventoAtendimento,
  type MensagemRecebidaEvento,
} from '@telos/contracts';
import {
  FieldValue,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';

@Injectable()
export class OutboxRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  private ref(eventId: string) {
    return this.firestore.collection('outbox').doc(eventId);
  }

  registrar(
    transaction: Transaction,
    evento: MensagemRecebidaEvento | EventoAtendimento | EnvioEvento,
  ) {
    transaction.create(this.ref(evento.eventId), evento);
  }

  registrarMensagemRecebida(
    transaction: Transaction,
    evento: MensagemRecebidaEvento,
  ) {
    this.registrar(transaction, evento);
  }

  async buscarEnvio(transaction: Transaction, eventId: string) {
    const doc = await transaction.get(this.ref(eventId));
    if (!doc.exists || doc.get('concluidoEm')) return null;
    const evento = envioEventoSchema.safeParse(doc.data());
    return evento.success ? evento.data : null;
  }

  async primeiroEnvio(transaction: Transaction, linhaChave: string) {
    const fila = await transaction.get(
      this.firestore
        .collection('outbox')
        .where('linhaChave', '==', linhaChave)
        .where('concluidoEm', '==', null)
        .orderBy('ocorridoEm')
        .limit(1),
    );
    return fila.empty ? null : envioEventoSchema.parse(fila.docs[0].data());
  }

  async buscarEnviosDisponiveis(agora: Date) {
    const fila = await this.firestore
      .collection('outbox')
      .where('disponivelEm', '<=', agora)
      .orderBy('disponivelEm')
      .limit(30)
      .get();
    return fila.docs.map((doc) => envioEventoSchema.parse(doc.data()));
  }

  reagendar(transaction: Transaction, eventId: string, disponivelEm: Date) {
    transaction.update(this.ref(eventId), { disponivelEm });
  }

  concluir(transaction: Transaction, eventId: string, concluidoEm: Date) {
    transaction.update(this.ref(eventId), {
      concluidoEm,
      disponivelEm: FieldValue.delete(),
    });
  }
}
