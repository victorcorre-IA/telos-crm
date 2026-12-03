import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { linhaSchema, webhookWahaSchema } from '@telos/contracts';
import type { Firestore } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';

@Injectable()
export class LinhaWebhookRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  async buscarPorToken(token: string) {
    const hash = createHash('sha256').update(token).digest('hex');
    const webhook = await this.firestore
      .collection('webhooksWaha')
      .doc(hash)
      .get();
    if (!webhook.exists) return null;
    const destino = webhookWahaSchema.parse(webhook.data());
    const linha = await this.firestore
      .doc(`empresas/${destino.empresaId}/linhas/${destino.linhaId}`)
      .get();
    return linha.exists
      ? { ...destino, linha: linhaSchema.parse(linha.data()) }
      : null;
  }
}
