import { Inject, Injectable } from '@nestjs/common';
import { linhaSchema } from '@telos/contracts';
import {
  FieldValue,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';

@Injectable()
export class LinhasRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  private ref(empresaId: string, linhaId: string) {
    return this.firestore.doc(`empresas/${empresaId}/linhas/${linhaId}`);
  }

  async buscar(transaction: Transaction, empresaId: string, linhaId: string) {
    const doc = await transaction.get(this.ref(empresaId, linhaId));
    return doc.exists ? linhaSchema.parse(doc.data()) : null;
  }

  reservar(
    transaction: Transaction,
    empresaId: string,
    linhaId: string,
    eventId: string,
    ate: Date,
  ) {
    transaction.update(this.ref(empresaId, linhaId), {
      envioEmCurso: { eventId, ate },
    });
  }

  liberar(
    transaction: Transaction,
    empresaId: string,
    linhaId: string,
    proximoEnvioEm: Date,
  ) {
    transaction.update(this.ref(empresaId, linhaId), {
      envioEmCurso: FieldValue.delete(),
      proximoEnvioEm,
    });
  }
}
