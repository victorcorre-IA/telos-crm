import { Inject, Injectable } from '@nestjs/common';
import {
  contatoSchema,
  conversaSchema,
  type PedidoDistribuicao,
} from '@telos/contracts';
import {
  FieldPath,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { estaNaFila } from '../domain/atendimento-humano.js';
import { ConversaNaoEncontrada } from '../domain/erros.js';

@Injectable()
export class ConversasDistribuicaoRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  private empresa(empresaId: string) {
    return this.firestore.collection('empresas').doc(empresaId);
  }

  async buscarNaFila(transaction: Transaction, evento: PedidoDistribuicao) {
    const empresa = this.empresa(evento.empresaId);
    const doc = await transaction.get(
      empresa.collection('conversas').doc(evento.conversaId),
    );
    if (!doc.exists) return null;
    const conversa = conversaSchema.parse(doc.data());
    if (
      !estaNaFila(conversa) ||
      conversa.revisao !== evento.revisao ||
      conversa.contatoId !== evento.contatoId
    )
      return null;
    const contato = await transaction.get(
      empresa.collection('contatos').doc(conversa.contatoId),
    );
    return contato.exists ? contatoSchema.parse(contato.data()) : null;
  }

  atribuir(
    transaction: Transaction,
    evento: PedidoDistribuicao,
    destino: { uid: string; nome: string; criterio: 'carteira' | 'rodizio' },
  ) {
    transaction.update(
      this.empresa(evento.empresaId)
        .collection('conversas')
        .doc(evento.conversaId),
      {
        estado: 'comAtendente',
        donoId: destino.uid,
        donoNome: destino.nome,
        criterioDistribuicao: destino.criterio,
      },
    );
  }

  async carteira(empresaId: string, somenteLeads: boolean, antes?: string) {
    const ref = this.empresa(empresaId).collection('contatos');
    let consulta = somenteLeads ? ref.where('donoCarteiraId', '==', null) : ref;
    consulta = consulta.orderBy(FieldPath.documentId()).limit(31);
    if (antes) consulta = consulta.startAfter(antes);
    const pagina = await consulta.get();
    const contatos = pagina.docs.slice(0, 30).map((doc) => {
      const { nome, telefone, donoCarteiraId } = contatoSchema.parse(
        doc.data(),
      );
      return { id: doc.id, nome, telefone, donoCarteiraId };
    });
    return {
      contatos,
      proximo: pagina.size > 30 ? (contatos.at(-1)?.id ?? null) : null,
    };
  }

  async transferir(
    transaction: Transaction,
    empresaId: string,
    contatoId: string,
    donoCarteiraId: string | null,
  ) {
    const ref = this.empresa(empresaId).collection('contatos').doc(contatoId);
    const doc = await transaction.get(ref);
    if (!doc.exists) throw new ConversaNaoEncontrada();
    contatoSchema.parse(doc.data());
    transaction.update(ref, { donoCarteiraId });
  }
}
