import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  contatoSchema,
  conversaSchema,
  mensagemRecebidaSchema,
  mensagemSaidaSchema,
  briefingDaPassagemSchema,
  type AssumirConversa,
  type MensagemPainel,
  type ResponderConversa,
} from '@telos/contracts';
import {
  FieldPath,
  type Firestore,
  type DocumentSnapshot,
} from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { PerfisRepository } from '../../contas/index.js';
import { OutboxRepository } from '../../eventos/index.js';
import { RajadasRepository } from '../../ia/index.js';
import {
  decidirAssumir,
  podeLerConversa,
  podeResponder,
  type AtorConversa,
} from '../domain/atendimento-humano.js';
import {
  ConversaEmConflito,
  ConversaNaoEncontrada,
  ConversaSemPermissao,
  OptOutAtivo,
} from '../domain/erros.js';
import { hashIds } from '../domain/ids.js';
import { PrazoDevolucao } from './prazo-devolucao.js';
import { FilaDeEnvio } from './fila-de-envio.js';

@Injectable()
export class AtendimentoHumanoRepository {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(PrazoDevolucao) private readonly prazoDevolucao: PrazoDevolucao,
    @Inject(FilaDeEnvio) private readonly filaDeEnvio: FilaDeEnvio,
    @Inject(RajadasRepository) private readonly rajadas: RajadasRepository,
  ) {}

  private conversa(empresaId: string, conversaId: string) {
    return this.firestore.doc(`empresas/${empresaId}/conversas/${conversaId}`);
  }

  async assumir(
    empresaId: string,
    conversaId: string,
    ator: AtorConversa,
    esperado: AssumirConversa,
    agora: Date,
  ) {
    const ref = this.conversa(empresaId, conversaId);
    const eventId = randomUUID();
    const traceId = randomUUID();
    return this.firestore.runTransaction(
      async (transaction) => {
        const conversa = lerConversa(await transaction.get(ref));
        const decisao = decidirAssumir(conversa, ator, esperado);
        if (decisao === 'jaAssumiu') return;
        if (decisao === 'conflito') throw new ConversaEmConflito();
        if (decisao === 'proibido') throw new ConversaSemPermissao();
        const contato = await transaction.get(
          ref.parent.parent!.collection('contatos').doc(conversa.contatoId),
        );
        const donoNome = await this.perfis.registrarAssuncao(
          transaction,
          empresaId,
          ator.uid,
          conversa.donoId,
          ator.papel,
          ator.revisaoAcesso,
          agora,
        );
        const atribuicao = {
          tipo: 'conversation.assigned' as const,
          eventId,
          traceId,
          empresaId,
          conversaId,
          donoId: ator.uid,
          contatoId: conversa.contatoId,
          revisao: conversa.revisao,
          ocorridoEm: agora,
        };
        const prazo =
          contato.exists && !contatoSchema.parse(contato.data()).optOut
            ? this.prazoDevolucao.registrar(transaction, atribuicao, conversa)
            : null;
        transaction.update(ref, {
          donoId: ator.uid,
          donoNome,
          criterioDistribuicao: null,
          semElegivelEm: null,
          estado: 'comAtendente',
          distribuicaoPedidoId: null,
          devolucaoPendenteId: prazo?.eventId ?? null,
        });
        this.outbox.registrar(transaction, atribuicao);
        return prazo;
      },
      { maxAttempts: 5 },
    );
  }

  async mensagens(
    empresaId: string,
    conversaId: string,
    ator: AtorConversa,
    antes?: string,
  ) {
    const ref = this.conversa(empresaId, conversaId);
    return this.firestore.runTransaction(
      async (transaction) => {
        const conversa = lerConversa(await transaction.get(ref));
        if (!podeLerConversa(conversa, ator)) throw new ConversaSemPermissao();
        const contato = contatoSchema.parse(
          (
            await transaction.get(
              ref.parent.parent!.collection('contatos').doc(conversa.contatoId),
            )
          ).data(),
        );
        const registroBriefing = conversa.passagemId
          ? (
              await transaction.get(
                ref.collection('atendimentos').doc(conversa.atendimentoAtualId),
              )
            ).get('briefingDaPassagem')
          : null;
        const briefing = registroBriefing
          ? briefingDaPassagemSchema.parse(registroBriefing)
          : null;
        const podeDevolverAoBot =
          !contato.optOut &&
          !contato.bloqueado &&
          conversa.estado !== 'encerrada' &&
          (ator.papel === 'gestor' || podeResponder(conversa, ator.uid)) &&
          Boolean(
            conversa.passagemId ||
            conversa.passagemPendenteId ||
            conversa.donoId ||
            contato.forcaHumano,
          ) &&
          (await this.rajadas.configuracao(transaction, empresaId))
            ?.enviosAtivos === true;
        const mensagensRef = ref.collection('mensagens');
        let pagina = mensagensRef
          .orderBy('enviadaEm', 'desc')
          .orderBy(FieldPath.documentId(), 'desc')
          .limit(31);
        if (antes) {
          const marco = await transaction.get(mensagensRef.doc(antes));
          if (!marco.exists) throw new ConversaNaoEncontrada();
          pagina = pagina.startAfter(marco);
        }
        const resultado = await transaction.get(pagina);
        const docs = resultado.docs.slice(0, 30);
        return {
          mensagens: docs.map(mostrarMensagem),
          optOut: contato.optOut,
          briefingDaPassagem: briefing
            ? { ...briefing, ocorridaEm: briefing.ocorridaEm.toISOString() }
            : null,
          podeDevolverAoBot,
          proximo: resultado.size > 30 ? (docs.at(-1)?.id ?? null) : null,
        };
      },
      { readOnly: true },
    );
  }

  async enfileirar(
    empresaId: string,
    conversaId: string,
    ator: AtorConversa,
    entrada: ResponderConversa,
    agora: Date,
  ) {
    const ref = this.conversa(empresaId, conversaId);
    const mensagemId = hashIds(
      'saida',
      empresaId,
      conversaId,
      ator.uid,
      entrada.operacaoId,
    );
    const traceId = randomUUID();
    const mensagemRef = ref.collection('mensagens').doc(mensagemId);
    return this.firestore.runTransaction(
      async (transaction) => {
        const [conversaDoc, repetida] = await transaction.getAll(
          ref,
          mensagemRef,
        );
        const conversa = lerConversa(conversaDoc);
        if (!podeResponder(conversa, ator.uid))
          throw new ConversaSemPermissao();
        if (conversa.revisao !== entrada.revisao)
          throw new ConversaEmConflito();
        const contato = contatoSchema.parse(
          (
            await transaction.get(
              ref.parent.parent!.collection('contatos').doc(conversa.contatoId),
            )
          ).data(),
        );
        if (contato.optOut) throw new OptOutAtivo();

        if (repetida.exists) {
          const anterior = mensagemSaidaSchema.parse(repetida.data());
          if (
            anterior.texto !== entrada.texto ||
            anterior.atendimentoId !== conversa.atendimentoAtualId
          )
            throw new ConversaEmConflito();
          return { mensagemId, evento: null };
        }
        const evento = this.filaDeEnvio.registrar(transaction, {
          traceId,
          empresaId,
          conversaId,
          mensagemId,
          linhaId: conversa.linhaId,
          revisao: conversa.revisao,
          atendimentoId: conversa.atendimentoAtualId,
          texto: entrada.texto,
          ocorridoEm: agora,
          uid: ator.uid,
        });
        if (conversa.devolucaoPendenteId)
          transaction.update(ref, { devolucaoPendenteId: null });
        return { mensagemId, evento };
      },
      { maxAttempts: 5 },
    );
  }

  devolverAoBot(
    empresaId: string,
    conversaId: string,
    ator: AtorConversa,
    esperado: AssumirConversa,
  ) {
    const ref = this.conversa(empresaId, conversaId);
    const geracaoBotId = randomUUID();
    return this.firestore.runTransaction(
      async (transaction) => {
        const conversa = lerConversa(await transaction.get(ref));
        if (
          conversa.revisao !== esperado.revisao ||
          conversa.donoId !== esperado.donoId ||
          conversa.estado === 'encerrada'
        )
          throw new ConversaEmConflito();
        if (ator.papel !== 'gestor' && !podeResponder(conversa, ator.uid))
          throw new ConversaSemPermissao();
        const contatoRef = ref.parent
          .parent!.collection('contatos')
          .doc(conversa.contatoId);
        const contato = contatoSchema.parse(
          (await transaction.get(contatoRef)).data(),
        );
        if (contato.optOut) throw new OptOutAtivo();
        if (
          contato.bloqueado ||
          !(await this.rajadas.configuracao(transaction, empresaId))
            ?.enviosAtivos
        )
          throw new ConversaEmConflito();
        if (conversa.donoId)
          await this.perfis.liberarConversa(
            transaction,
            empresaId,
            conversa.donoId,
          );
        transaction.update(contatoRef, { forcaHumano: false });
        transaction.update(ref, {
          estado: 'iaAtendendo',
          donoId: null,
          donoNome: null,
          criterioDistribuicao: null,
          silenciadaAte: null,
          passagemId: null,
          passagemPendenteId: null,
          devolucaoPendenteId: null,
          distribuicaoPedidoId: null,
          semElegivelEm: null,
          turnoIa: null,
          geracaoBotId,
        });
      },
      { maxAttempts: 5 },
    );
  }
}

function lerConversa(doc: DocumentSnapshot) {
  if (!doc.exists) throw new ConversaNaoEncontrada();
  return conversaSchema.parse(doc.data());
}

function mostrarMensagem(doc: DocumentSnapshot): MensagemPainel {
  if (doc.get('direcao') === 'saida') {
    const { texto, enviadaEm, estadoEnvio, motivo, origemAutomatica } =
      mensagemSaidaSchema.parse(doc.data());
    return {
      id: doc.id,
      direcao: 'saida',
      texto,
      enviadaEm: enviadaEm.toISOString(),
      estadoEnvio,
      motivo,
      ...(origemAutomatica && { origemAutomatica: origemAutomatica.tipo }),
    };
  }
  const { texto, enviadaEm } = mensagemRecebidaSchema.parse(doc.data());
  return {
    id: doc.id,
    direcao: 'entrada',
    texto,
    enviadaEm: enviadaEm.toISOString(),
  };
}
