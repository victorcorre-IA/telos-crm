import { Inject, Injectable } from '@nestjs/common';
import { conexaoPresencaSchema } from '@telos/contracts';
import type { Database } from 'firebase-admin/database';
import { z } from 'zod';
import { FIREBASE_DATABASE } from '../../../infra/firebase.module.js';
import { withDeadline } from '../../../infra/deadline.js';
import type { Presencas } from '../domain/distribuir.js';

const arvorePresenca = z.record(z.string(), z.record(z.string(), z.unknown()));

@Injectable()
export class PresencaRepository {
  constructor(@Inject(FIREBASE_DATABASE) private readonly banco: Database) {}

  async consultar(empresaId: string): Promise<Presencas> {
    const snapshot = await withDeadline(
      this.banco.ref('presenca').child(empresaId).get(),
      4_000,
    );
    const valor: unknown = snapshot.val();
    const presencas = new Map<string, Set<number>>();
    if (valor === null) return presencas;
    for (const [uid, conexoes] of Object.entries(arvorePresenca.parse(valor))) {
      const revisoes = new Set<number>();
      for (const conexao of Object.values(conexoes)) {
        const resultado = conexaoPresencaSchema.safeParse(conexao);
        if (resultado.success) revisoes.add(resultado.data.revisaoAcesso);
      }
      if (revisoes.size > 0) presencas.set(uid, revisoes);
    }
    return presencas;
  }
}
