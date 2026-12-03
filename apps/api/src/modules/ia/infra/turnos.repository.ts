import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  turnoIaRegistroSchema,
  type PedidoTurnoIa,
  type PedidoPassagem,
  type TurnoIaRegistro,
  type TurnoIaResumo,
} from '@telos/contracts';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { ConversasIaRepository } from '../../conversas/index.js';
import { OutboxRepository } from '../../eventos/index.js';
import { motivoParaIgnorarTurno } from '../domain/guardrails.js';
import { RajadasRepository } from './rajadas.repository.js';

type Resultado =
  | {
      decisao: 'passagemSinalizada';
      motivo: PedidoPassagem['motivo'];
      resumo?: string;
    }
  | {
      decisao: 'respostaPreparada';
      motivo: 'envioDesabilitado';
      resumo: string;
      texto: string;
    }
  | { decisao: 'ignorado'; motivo: string };
type Checkpoint = Pick<TurnoIaRegistro, 'modelo' | 'entrada' | 'tentativas'>;
type Dados = Awaited<ReturnType<ConversasIaRepository['buscar']>>;

@Injectable()
export class TurnosRepository {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(RajadasRepository) private readonly rajadas: RajadasRepository,
    @Inject(ConversasIaRepository)
    private readonly conversas: ConversasIaRepository,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  private ref(pedido: PedidoTurnoIa) {
    return this.firestore.doc(
      `empresas/${pedido.empresaId}/conversas/${pedido.conversaId}/turnosIa/${pedido.eventId}`,
    );
  }

  private motivo(dados: Dados, pedido: PedidoTurnoIa, agora: Date) {
    if (!dados || dados.conversa.contatoId !== pedido.contatoId)
      return 'conversaIndisponivel';
    if (dados.conversa.geracaoBotId !== pedido.geracaoBotId)
      return 'botReativado';
    if (
      !this.config.get<boolean>('TELOS_TURNOS_IA') ||
      dados.empresa.status !== 'ativa' ||
      dados.empresa.ia?.turnosAtivos !== true
    )
      return 'turnosDesabilitados';
    return motivoParaIgnorarTurno(
      dados.conversa,
      dados.contato,
      pedido.revisao,
      agora,
    );
  }

  private resumir(
    transaction: Transaction,
    pedido: PedidoTurnoIa,
    dados: Dados,
    estado: TurnoIaResumo['estado'],
  ) {
    if (
      dados?.conversa.revisao === pedido.revisao &&
      dados.conversa.turnoIa?.rajadaId === pedido.eventId
    )
      this.conversas.publicarResumo(transaction, pedido, estado);
  }

  private concluir(
    transaction: Transaction,
    pedido: PedidoTurnoIa,
    dados: Dados,
    resultado: Resultado,
    agora: Date,
  ) {
    const envio =
      resultado.decisao === 'respostaPreparada' &&
      dados?.empresa.ia?.enviosAtivos &&
      dados.conversa.estado === 'iaAtendendo' &&
      dados.conversa.turnoIa?.rajadaId === pedido.eventId
        ? this.conversas.enfileirarRespostaIa(
            transaction,
            pedido,
            dados.conversa,
            resultado.texto,
            agora,
          )
        : null;
    const decisao = envio ? 'respostaEnfileirada' : resultado.decisao;
    const motivo = envio ? 'envioEnfileirado' : resultado.motivo;
    const resumo = 'resumo' in resultado ? resultado.resumo : undefined;
    transaction.update(this.ref(pedido), {
      decisao,
      motivo,
      ...(resumo && { resumo }),
      estado: 'concluido',
      concluidoEm: agora,
      envioDaIa: envio ? 'enfileirado' : 'desabilitado',
    });
    this.outbox.concluirTurnoIa(transaction, pedido.eventId);
    this.resumir(transaction, pedido, dados, decisao);
    const passagem: PedidoPassagem | null =
      resultado.decisao === 'passagemSinalizada'
        ? {
            tipo: 'handoff.requested',
            eventId: 'passagem_' + pedido.eventId,
            traceId: pedido.traceId,
            empresaId: pedido.empresaId,
            conversaId: pedido.conversaId,
            contatoId: pedido.contatoId,
            revisao: pedido.revisao,
            ocorridoEm: agora,
            turnoIaId: pedido.eventId,
            motivo: resultado.motivo,
            leituraIa: resultado.resumo ?? null,
            iaDisponivelEm: agora,
          }
        : null;
    if (passagem) {
      this.conversas.prepararPassagem(transaction, pedido, passagem);
      this.outbox.registrar(transaction, passagem);
    }
    return {
      tipo: 'finalizado' as const,
      decisao,
      motivo,
      ...(resumo && { resumo }),
      passagem,
      envio,
    };
  }

  preparar(eventId: string, agora: Date) {
    return this.firestore.runTransaction(
      async (transaction) => {
        const pedido = await this.outbox.buscarTarefaIa(eventId, transaction);
        if (pedido?.tipo !== 'ai.turn.requested')
          return { tipo: 'encerrado' as const };
        if (pedido.iaDisponivelEm > agora)
          return { tipo: 'aguardar' as const, pedido };

        const ref = this.ref(pedido);
        const registro = await transaction.get(ref);
        const rajada = await this.rajadas.buscar(transaction, pedido);
        const dados = await this.conversas.buscar(transaction, pedido);
        const motivo = this.motivo(dados, pedido, agora);
        if (rajada?.eventId === pedido.eventId)
          this.rajadas.fechar(transaction, pedido);
        if (!registro.exists) {
          const novo: TurnoIaRegistro = {
            rajadaId: pedido.eventId,
            empresaId: pedido.empresaId,
            conversaId: pedido.conversaId,
            revisao: pedido.revisao,
            traceId: pedido.traceId,
            estado: 'processando',
            iniciadoEm: agora,
            expiraEm: new Date(agora.getTime() + 30 * 24 * 60 * 60_000),
            tentativas: [],
            envioDaIa: 'desabilitado',
          };
          transaction.create(ref, novo);
        }
        if (motivo || registro.exists) {
          // Uma execução com resultado desconhecido libera a Conversa para revisão humana.
          const resultado: Resultado = motivo
            ? { decisao: 'ignorado', motivo }
            : { decisao: 'passagemSinalizada', motivo: 'turnoInterrompido' };
          return this.concluir(transaction, pedido, dados, resultado, agora);
        }

        this.resumir(transaction, pedido, dados, 'processando');
        this.outbox.reservarTurnoIa(
          transaction,
          pedido.eventId,
          new Date(agora.getTime() + 60_000),
        );
        return { tipo: 'reservado' as const, pedido };
      },
      { maxAttempts: 3 },
    );
  }

  checkpoint(pedido: PedidoTurnoIa, checkpoint: Checkpoint, agora: Date) {
    return this.firestore.runTransaction(
      async (transaction) => {
        const ref = this.ref(pedido);
        const doc = await transaction.get(ref);
        if (
          !doc.exists ||
          turnoIaRegistroSchema.parse(doc.data()).estado !== 'processando'
        )
          return false;
        const dados = await this.conversas.buscar(transaction, pedido);
        transaction.update(ref, checkpoint);
        return this.motivo(dados, pedido, agora) === null;
      },
      { maxAttempts: 3 },
    );
  }

  finalizar(pedido: PedidoTurnoIa, resultado: Resultado, agora: Date) {
    return this.firestore.runTransaction(
      async (transaction) => {
        const doc = await transaction.get(this.ref(pedido));
        if (
          !doc.exists ||
          turnoIaRegistroSchema.parse(doc.data()).estado !== 'processando'
        )
          return { tipo: 'encerrado' as const };
        const dados = await this.conversas.buscar(transaction, pedido);
        const motivo = this.motivo(dados, pedido, agora);
        const final: Resultado = motivo
          ? { decisao: 'ignorado', motivo }
          : resultado;
        return this.concluir(transaction, pedido, dados, final, agora);
      },
      { maxAttempts: 3 },
    );
  }
}
