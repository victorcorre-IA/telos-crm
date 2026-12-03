import { Inject, Injectable } from '@nestjs/common';
import {
  envioEventoSchema,
  tarefaDistribuicaoSchema,
  tarefaIaSchema,
  type ResultadoDistribuicao,
  type TarefaDistribuicao,
  type EnvioEvento,
  type EventoAtendimento,
  type MensagemRecebidaEvento,
  type PedidoTurnoIa,
  type TarefaIa,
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
    evento:
      | MensagemRecebidaEvento
      | EventoAtendimento
      | EnvioEvento
      | TarefaDistribuicao
      | TarefaIa,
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

  async buscarTarefaIa(eventId: string, transaction?: Transaction) {
    const ref = this.ref(eventId);
    const doc = await (transaction ? transaction.get(ref) : ref.get());
    if (!doc.exists || !doc.get('iaDisponivelEm')) return null;
    return tarefaIaSchema.parse(doc.data());
  }

  async buscarTurnosIaDisponiveis(agora: Date) {
    const fila = await this.firestore
      .collection('outbox')
      .where('iaDisponivelEm', '<=', agora)
      .orderBy('iaDisponivelEm')
      .limit(12)
      .get();
    return fila.docs.map((doc) => tarefaIaSchema.parse(doc.data()));
  }

  estenderRajada(transaction: Transaction, evento: PedidoTurnoIa) {
    const { fechaEm, iaDisponivelEm, mensagens } = evento;
    transaction.update(this.ref(evento.eventId), {
      fechaEm,
      iaDisponivelEm,
      mensagens,
    });
  }

  reservarTurnoIa(transaction: Transaction, eventId: string, ate: Date) {
    transaction.update(this.ref(eventId), { iaDisponivelEm: ate });
  }

  concluirTurnoIa(transaction: Transaction, eventId: string) {
    transaction.update(this.ref(eventId), {
      iaDisponivelEm: FieldValue.delete(),
    });
  }

  async buscarPedidoDistribuicao(eventId: string, transaction?: Transaction) {
    const ref = this.ref(eventId);
    const doc = await (transaction ? transaction.get(ref) : ref.get());
    if (!doc.exists || !doc.get('distribuicaoPendenteEm')) return null;
    return tarefaDistribuicaoSchema.parse(doc.data());
  }

  async buscarDistribuicoesDisponiveis(agora: Date) {
    const fila = await this.firestore
      .collection('outbox')
      .where('distribuicaoPendenteEm', '<=', agora)
      .orderBy('distribuicaoPendenteEm')
      .limit(30)
      .get();
    return fila.docs.map((doc) => tarefaDistribuicaoSchema.parse(doc.data()));
  }

  concluirDistribuicao(
    transaction: Transaction,
    evento: TarefaDistribuicao,
    resultado: ResultadoDistribuicao,
    consumidoEm: Date,
  ) {
    transaction.create(
      this.firestore
        .collection('consumos')
        .doc('distribuicao_' + evento.eventId),
      {
        ...resultado,
        eventId: evento.eventId,
        traceId: evento.traceId,
        empresaId: evento.empresaId,
        conversaId: evento.conversaId,
        revisao: evento.revisao,
        consumidoEm,
      },
    );
    transaction.update(this.ref(evento.eventId), {
      distribuicaoPendenteEm: FieldValue.delete(),
    });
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
