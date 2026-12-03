import { Inject, Injectable } from '@nestjs/common';
import {
  contatoSchema,
  conversaSchema,
  type Conversa,
  type PedidoDevolucao,
  type PedidoDistribuicao,
} from '@telos/contracts';
import {
  FieldPath,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { estaNaFila } from '../domain/atendimento-humano.js';
import { decidirDevolucao } from '../domain/devolucao-ao-rodizio.js';
import { ConversaNaoEncontrada } from '../domain/erros.js';

@Injectable()
export class ConversasDistribuicaoRepository {
  constructor(@Inject(FIRESTORE) private readonly firestore: Firestore) {}

  private empresa(empresaId: string) {
    return this.firestore.collection('empresas').doc(empresaId);
  }

  private ref(evento: Pick<PedidoDistribuicao, 'empresaId' | 'conversaId'>) {
    return this.empresa(evento.empresaId)
      .collection('conversas')
      .doc(evento.conversaId);
  }

  async buscarNaFila(transaction: Transaction, evento: PedidoDistribuicao) {
    const empresa = this.empresa(evento.empresaId);
    const doc = await transaction.get(this.ref(evento));
    if (!doc.exists) return null;
    const conversa = conversaSchema.parse(doc.data());
    if (
      !estaNaFila(conversa) ||
      conversa.revisao !== evento.revisao ||
      conversa.contatoId !== evento.contatoId ||
      (conversa.distribuicaoPedidoId !== undefined &&
        conversa.distribuicaoPedidoId !== (evento.pedidoId ?? evento.eventId))
    )
      return null;
    const contato = await transaction.get(
      empresa.collection('contatos').doc(conversa.contatoId),
    );
    return contato.exists
      ? { conversa, contato: contatoSchema.parse(contato.data()) }
      : null;
  }

  vincularPedido(
    transaction: Transaction,
    evento: PedidoDistribuicao,
    pedidoId: string,
  ) {
    transaction.update(this.ref(evento), { distribuicaoPedidoId: pedidoId });
  }

  marcarSemElegivel(
    transaction: Transaction,
    evento: PedidoDistribuicao,
    agora: Date,
  ) {
    transaction.update(this.ref(evento), {
      semElegivelEm: agora,
      distribuicaoPedidoId: null,
    });
  }

  atribuir(
    transaction: Transaction,
    evento: PedidoDistribuicao,
    destino: {
      uid: string;
      nome: string;
      criterio: 'carteira' | 'rodizio';
      devolucaoPendenteId: string | null;
    },
  ) {
    transaction.update(this.ref(evento), {
      estado: 'comAtendente',
      donoId: destino.uid,
      donoNome: destino.nome,
      criterioDistribuicao: destino.criterio,
      semElegivelEm: null,
      distribuicaoPedidoId: null,
      devolucaoPendenteId: destino.devolucaoPendenteId,
    });
  }

  async prepararDevolucao(
    transaction: Transaction,
    evento: PedidoDevolucao,
    agora: Date,
  ) {
    const doc = await transaction.get(this.ref(evento));
    return doc.exists
      ? decidirDevolucao(conversaSchema.parse(doc.data()), evento, agora)
      : null;
  }

  devolver(
    transaction: Transaction,
    evento: PedidoDevolucao,
    alteracoes: Required<Pick<Conversa, 'devolucoes' | 'exclusoesRodizio'>>,
    pedidoId: string,
  ) {
    transaction.update(this.ref(evento), {
      ...alteracoes,
      estado: 'aguardandoHumano',
      donoId: null,
      donoNome: null,
      criterioDistribuicao: null,
      devolucaoPendenteId: null,
      semElegivelEm: null,
      distribuicaoSolicitadaNaRevisao: evento.revisao,
      distribuicaoPedidoId: pedidoId,
    });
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
