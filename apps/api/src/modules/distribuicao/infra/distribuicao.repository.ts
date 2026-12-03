import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  PedidoDevolucao,
  PedidoDistribuicao,
  ResultadoDistribuicao,
  TarefaDistribuicao,
} from '@telos/contracts';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import {
  ConversasDistribuicaoRepository,
  PrazoDevolucao,
} from '../../conversas/index.js';
import { ContaNaoEncontrada, PerfisRepository } from '../../contas/index.js';
import { OutboxRepository } from '../../eventos/index.js';
import { decidirDistribuicao, type Presencas } from '../domain/distribuir.js';
import { proximaTentativa } from '../domain/sem-elegivel.js';

type Consumo = {
  resultado: ResultadoDistribuicao;
  proximo?: TarefaDistribuicao | null;
};

@Injectable()
export class DistribuicaoRepository {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(ConversasDistribuicaoRepository)
    private readonly conversas: ConversasDistribuicaoRepository,
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(PrazoDevolucao) private readonly prazoDevolucao: PrazoDevolucao,
  ) {}

  async consumir(eventId: string, presencas: Presencas, agora: Date) {
    return this.firestore.runTransaction(
      async (transaction): Promise<Consumo> => {
        const evento = await this.outbox.buscarPedidoDistribuicao(
          eventId,
          transaction,
        );
        if (!evento || evento.distribuicaoPendenteEm > agora)
          return { resultado: { resultado: 'ignorada' } };
        if (evento.tipo === 'distribution.return.requested')
          return this.devolver(transaction, evento, agora);
        const naFila = await this.conversas.buscarNaFila(transaction, evento);
        if (!naFila) {
          this.outbox.concluirDistribuicao(
            transaction,
            evento,
            { resultado: 'ignorada' },
            agora,
          );
          return { resultado: { resultado: 'ignorada' } };
        }

        const empresa = await this.perfis.buscarEmpresa(
          evento.empresaId,
          transaction,
        );
        if (!empresa) throw new ContaNaoEncontrada();
        const online = await this.perfis.buscarAtendentesOnline(
          transaction,
          evento.empresaId,
          presencas.keys(),
        );
        const decisao = decidirDistribuicao(
          evento.somenteRodizio ? null : naFila.contato.donoCarteiraId,
          online,
          presencas,
          agora,
          empresa.fuso,
          naFila.conversa.exclusoesRodizio,
        );
        const destino =
          decisao && online.find(({ uid }) => uid === decisao.uid);
        if (!decisao || !destino) {
          const resultado = { resultado: 'fila' } as const;
          this.outbox.concluirDistribuicao(
            transaction,
            evento,
            resultado,
            agora,
          );
          const tentativa = proximaTentativa(
            evento.tentativa,
            agora,
            this.config.get<number>('TELOS_DISTRIBUICAO_DEMO_INTERVALO_MS'),
          );
          if (tentativa) {
            const pedidoId = evento.pedidoId ?? evento.eventId;
            if (naFila.conversa.distribuicaoPedidoId === undefined)
              this.conversas.vincularPedido(transaction, evento, pedidoId);
            const proximo = {
              ...evento,
              ...tentativa,
              tipo: 'distribution.retry.requested' as const,
              eventId: 'retry_' + evento.eventId,
              pedidoId,
              ocorridoEm: agora,
            };
            this.outbox.registrar(transaction, proximo);
            return { resultado, proximo };
          }
          this.conversas.marcarSemElegivel(transaction, evento, agora);
          this.outbox.registrar(transaction, {
            tipo: 'distribution.no_eligible',
            eventId: 'sem_elegivel_' + evento.eventId,
            traceId: evento.traceId,
            empresaId: evento.empresaId,
            conversaId: evento.conversaId,
            contatoId: evento.contatoId,
            revisao: evento.revisao,
            ocorridoEm: agora,
          });
          return { resultado };
        }

        const atribuicao = {
          tipo: 'conversation.assigned' as const,
          eventId: randomUUID(),
          traceId: evento.traceId,
          empresaId: evento.empresaId,
          conversaId: evento.conversaId,
          contatoId: evento.contatoId,
          donoId: destino.uid,
          revisao: evento.revisao,
          ocorridoEm: agora,
        };
        const prazo = naFila.contato.optOut
          ? null
          : this.prazoDevolucao.registrar(
              transaction,
              atribuicao,
              naFila.conversa,
            );
        this.conversas.atribuir(transaction, evento, {
          ...decisao,
          nome: destino.nome,
          devolucaoPendenteId: prazo?.eventId ?? null,
        });
        this.perfis.registrarAtribuicao(
          transaction,
          evento.empresaId,
          destino.uid,
          destino.conversasAbertas,
          agora,
        );
        this.outbox.registrar(transaction, atribuicao);
        const resultado = { resultado: 'atribuida' as const, ...decisao };
        this.outbox.concluirDistribuicao(transaction, evento, resultado, agora);
        return { resultado, proximo: prazo };
      },
      { maxAttempts: 5 },
    );
  }

  private async devolver(
    transaction: Transaction,
    evento: PedidoDevolucao,
    agora: Date,
  ): Promise<Consumo> {
    const mudanca = await this.conversas.prepararDevolucao(
      transaction,
      evento,
      agora,
    );
    if (!mudanca) {
      const resultado = { resultado: 'ignorada' } as const;
      this.outbox.concluirDistribuicao(transaction, evento, resultado, agora);
      return { resultado };
    }

    await this.perfis.liberarConversa(
      transaction,
      evento.empresaId,
      evento.donoId,
    );
    const proximo: PedidoDistribuicao = {
      tipo: 'conversation.returned',
      eventId: 'devolvida_' + evento.eventId,
      traceId: evento.traceId,
      empresaId: evento.empresaId,
      conversaId: evento.conversaId,
      contatoId: evento.contatoId,
      revisao: evento.revisao,
      ocorridoEm: agora,
      distribuicaoPendenteEm: agora,
      tentativa: 0,
      somenteRodizio: true,
    };
    this.conversas.devolver(transaction, evento, mudanca, proximo.eventId);
    const resultado = { resultado: 'devolvida' } as const;
    this.outbox.registrar(transaction, proximo);
    this.outbox.concluirDistribuicao(transaction, evento, resultado, agora);
    return { resultado, proximo };
  }

  async transferirCarteira(
    empresaId: string,
    contatoId: string,
    donoCarteiraId: string | null,
  ) {
    await this.firestore.runTransaction(
      async (transaction) => {
        if (donoCarteiraId) {
          const perfil = await this.perfis.buscarAtendente(
            empresaId,
            donoCarteiraId,
            transaction,
          );
          if (!perfil?.ativo) throw new ContaNaoEncontrada();
        }
        await this.conversas.transferir(
          transaction,
          empresaId,
          contatoId,
          donoCarteiraId,
        );
      },
      { maxAttempts: 5 },
    );
  }
}
