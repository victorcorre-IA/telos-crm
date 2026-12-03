import { Inject, Injectable } from '@nestjs/common';
import {
  mensagemSaidaSchema,
  type EnvioEvento,
  type MensagemSaida,
} from '@telos/contracts';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { OutboxRepository } from '../../eventos/index.js';
import { hashIds } from '../domain/ids.js';

type Entrada = Pick<
  EnvioEvento,
  | 'empresaId'
  | 'linhaId'
  | 'conversaId'
  | 'mensagemId'
  | 'revisao'
  | 'traceId'
  | 'ocorridoEm'
> &
  Pick<MensagemSaida, 'atendimentoId' | 'texto' | 'uid' | 'origemAutomatica'>;

@Injectable()
export class FilaDeEnvio {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
  ) {}

  registrar(transaction: Transaction, entrada: Entrada) {
    const {
      empresaId,
      conversaId,
      mensagemId,
      linhaId,
      ocorridoEm,
      atendimentoId,
      texto,
      uid,
      origemAutomatica,
    } = entrada;
    const evento: EnvioEvento = {
      tipo: 'message.send.requested',
      eventId: hashIds('message.send.requested', mensagemId),
      traceId: entrada.traceId,
      empresaId,
      conversaId,
      mensagemId,
      linhaId,
      linhaChave: hashIds(empresaId, linhaId),
      revisao: entrada.revisao,
      ocorridoEm,
      disponivelEm: ocorridoEm,
      concluidoEm: null,
    };
    const ref = this.firestore.doc(
      `empresas/${empresaId}/conversas/${conversaId}/mensagens/${mensagemId}`,
    );
    transaction.create(
      ref,
      mensagemSaidaSchema.parse({
        direcao: 'saida',
        atendimentoId,
        texto,
        enviadaEm: ocorridoEm,
        estadoEnvio: 'pendente',
        ...(origemAutomatica ? { origemAutomatica } : { uid }),
      }),
    );
    this.outbox.registrar(transaction, evento);
    return evento;
  }
}
