import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  contatoSchema,
  conversaSchema,
  linhaSchema,
  mensagemSaidaSchema,
  type EnvioEvento,
  type MensagemSaida,
} from '@telos/contracts';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { z } from 'zod';
import { FIRESTORE } from '../../../infra/firebase.module.js';
import { LinhasRepository, type ResultadoWaha } from '../../canais/index.js';
import { PerfisRepository } from '../../contas/index.js';
import { OutboxRepository } from '../../eventos/index.js';
import { motivoParaIgnorarTurno } from '../../ia/index.js';
import { podeResponder } from '../domain/atendimento-humano.js';
import { proximaJanelaDeEnvio } from '../domain/politica-envio.js';

type Preparacao =
  | { tipo: 'concluido' }
  | { tipo: 'adiado'; evento: EnvioEvento }
  | {
      tipo: 'enviar';
      evento: EnvioEvento;
      linha: z.output<typeof linhaSchema>;
      chatId: string;
      texto: string;
      ate: Date;
      fuso: string;
    };

@Injectable()
export class EnviosRepository {
  constructor(
    @Inject(FIRESTORE) private readonly firestore: Firestore,
    @Inject(LinhasRepository) private readonly linhas: LinhasRepository,
    @Inject(PerfisRepository) private readonly perfis: PerfisRepository,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  private refs(evento: EnvioEvento) {
    const empresa = this.firestore.collection('empresas').doc(evento.empresaId);
    const conversa = empresa.collection('conversas').doc(evento.conversaId);
    return {
      empresa,
      conversa,
      mensagem: conversa.collection('mensagens').doc(evento.mensagemId),
    };
  }

  async preparar(
    eventId: string,
    agora: Date,
    intervaloMs: number,
  ): Promise<Preparacao> {
    return this.firestore.runTransaction(
      async (transaction): Promise<Preparacao> => {
        const evento = await this.outbox.buscarEnvio(transaction, eventId);
        if (!evento) return { tipo: 'concluido' };
        if (evento.disponivelEm > agora) return { tipo: 'adiado', evento };

        const { empresa, conversa, mensagem } = this.refs(evento);
        const [conversaDoc, mensagemDoc] = await transaction.getAll(
          conversa,
          mensagem,
        );
        const linha = await this.linhas.buscar(
          transaction,
          evento.empresaId,
          evento.linhaId,
        );
        if (!conversaDoc.exists || !mensagemDoc.exists) {
          this.outbox.concluir(transaction, eventId, agora);
          return { tipo: 'concluido' };
        }
        const atual = conversaSchema.parse(conversaDoc.data());
        const saida = mensagemSaidaSchema.parse(mensagemDoc.data());
        if (saida.estadoEnvio === 'enviando') {
          // A reserva venceu sem resultado gravado. O WAHA pode ter aceitado a mensagem.
          transaction.update(mensagem, {
            estadoEnvio: 'incerta',
            motivo: 'Envio sem confirmação do WAHA.',
          });
          if (linha?.envioEmCurso?.eventId === eventId) {
            this.linhas.liberar(
              transaction,
              evento.empresaId,
              evento.linhaId,
              new Date(agora.getTime() + intervaloMs),
            );
          }
          this.outbox.concluir(transaction, eventId, agora);
          return { tipo: 'concluido' };
        }
        if (saida.estadoEnvio !== 'pendente') {
          this.outbox.concluir(transaction, eventId, agora);
          return { tipo: 'concluido' };
        }

        const contatoDoc = await transaction.get(
          empresa.collection('contatos').doc(atual.contatoId),
        );
        const contato = contatoSchema.parse(contatoDoc.data());
        const perfil = saida.uid
          ? await this.perfis.buscarAtendente(
              evento.empresaId,
              saida.uid,
              transaction,
            )
          : null;
        const infoEmpresa = await this.perfis.buscarEmpresa(
          evento.empresaId,
          transaction,
        );
        const origem = saida.origemAutomatica;
        const podeEnviar =
          atual.revisao === evento.revisao &&
          (origem?.tipo === 'ia'
            ? this.config.get<boolean>('TELOS_TURNOS_IA') === true &&
              infoEmpresa?.status === 'ativa' &&
              infoEmpresa.ia?.turnosAtivos === true &&
              infoEmpresa.ia.enviosAtivos === true &&
              atual.estado === 'iaAtendendo' &&
              atual.turnoIa?.rajadaId === origem.turnoIaId &&
              motivoParaIgnorarTurno(atual, contato, evento.revisao, agora) ===
                null
            : origem?.tipo === 'passagemParaHumano'
              ? !contato.bloqueado &&
                atual.estado !== 'encerrada' &&
                atual.passagemId === origem.passagemId &&
                atual.aguardandoDesde !== null
              : Boolean(
                  saida.uid && perfil?.ativo && podeResponder(atual, saida.uid),
                ));
        const bloqueio = contato.optOut
          ? 'O Contato pediu para interromper os envios.'
          : podeEnviar
            ? null
            : 'O Atendimento ou a permissão de envio mudou.';
        if (bloqueio) {
          transaction.update(mensagem, {
            estadoEnvio: 'bloqueada',
            motivo: bloqueio,
          });
          this.outbox.concluir(transaction, eventId, agora);
          return { tipo: 'concluido' };
        }
        const chatId = contato.whatsappIds[0];
        if (!linha || linha.status !== 'ativa' || !infoEmpresa || !chatId) {
          transaction.update(mensagem, {
            estadoEnvio: 'falhou',
            motivo: 'Linha ou Contato indisponível.',
          });
          this.outbox.concluir(transaction, eventId, agora);
          return { tipo: 'concluido' };
        }

        const primeiro = await this.outbox.primeiroEnvio(
          transaction,
          evento.linhaChave,
        );
        const proximoHorario = Math.max(
          agora.getTime(),
          linha.proximoEnvioEm?.getTime() ?? 0,
          linha.envioEmCurso?.ate.getTime() ?? 0,
        );
        const vez =
          !primeiro || primeiro.eventId === eventId
            ? proximoHorario
            : Math.max(
                proximoHorario,
                agora.getTime() + 2_000,
                primeiro.disponivelEm.getTime(),
              );
        const disponivelEm = proximaJanelaDeEnvio(
          new Date(vez),
          infoEmpresa.fuso,
        );
        if (disponivelEm > agora) {
          this.outbox.reagendar(transaction, eventId, disponivelEm);
          return { tipo: 'adiado', evento: { ...evento, disponivelEm } };
        }

        const ate = new Date(agora.getTime() + 30_000);
        this.linhas.reservar(
          transaction,
          evento.empresaId,
          evento.linhaId,
          eventId,
          ate,
        );
        transaction.update(mensagem, { estadoEnvio: 'enviando' });
        this.outbox.reagendar(transaction, eventId, ate);
        return {
          tipo: 'enviar',
          evento,
          linha,
          chatId,
          texto: saida.texto,
          ate,
          fuso: infoEmpresa.fuso,
        };
      },
      { maxAttempts: 5 },
    );
  }

  async adiarReserva(evento: EnvioEvento, disponivelEm: Date) {
    const { mensagem } = this.refs(evento);
    await this.firestore.runTransaction(
      async (transaction) => {
        const atual = await this.outbox.buscarEnvio(
          transaction,
          evento.eventId,
        );
        const linha = await this.linhas.buscar(
          transaction,
          evento.empresaId,
          evento.linhaId,
        );
        const doc = await transaction.get(mensagem);
        if (
          !atual ||
          !doc.exists ||
          linha?.envioEmCurso?.eventId !== evento.eventId
        )
          return;
        const saida = mensagemSaidaSchema.parse(doc.data());
        if (saida.estadoEnvio !== 'enviando') return;
        transaction.update(mensagem, { estadoEnvio: 'pendente' });
        this.linhas.liberar(
          transaction,
          evento.empresaId,
          evento.linhaId,
          disponivelEm,
        );
        this.outbox.reagendar(transaction, evento.eventId, disponivelEm);
      },
      { maxAttempts: 5 },
    );
    return { ...evento, disponivelEm };
  }

  async concluirEnvio(
    evento: EnvioEvento,
    resultado: ResultadoWaha,
    agora: Date,
    ate: Date,
    intervaloMs: number,
  ) {
    const { conversa, mensagem } = this.refs(evento);
    await this.firestore.runTransaction(
      async (transaction) => {
        const atualEvento = await this.outbox.buscarEnvio(
          transaction,
          evento.eventId,
        );
        if (!atualEvento) return;
        const [conversaDoc, mensagemDoc] = await transaction.getAll(
          conversa,
          mensagem,
        );
        const linha = await this.linhas.buscar(
          transaction,
          evento.empresaId,
          evento.linhaId,
        );
        if (!mensagemDoc.exists) {
          this.outbox.concluir(transaction, evento.eventId, agora);
          this.liberarLinha(transaction, evento, linha, agora, intervaloMs);
          return;
        }
        const mensagemAtual = mensagemSaidaSchema.parse(mensagemDoc.data());
        if (mensagemAtual.estadoEnvio !== 'enviando') return;
        const registro: Partial<MensagemSaida> = {
          estadoEnvio: resultado.estado,
        };
        if (resultado.estado === 'enviada') {
          registro.wahaMensagemId = resultado.wahaMensagemId;
          if (conversaDoc.exists) {
            const atual = conversaSchema.parse(conversaDoc.data());
            if (
              atual.revisao === evento.revisao &&
              agora >= atual.ultimaMensagem.enviadaEm
            ) {
              transaction.update(conversa, {
                ultimaMensagem: {
                  mensagemId: evento.mensagemId,
                  texto: mensagemAtual.texto.slice(0, 240),
                  enviadaEm: agora,
                },
                ...(mensagemAtual.origemAutomatica?.tipo !==
                  'passagemParaHumano' &&
                  atual.ultimaMensagem.enviadaEm <= evento.ocorridoEm && {
                    aguardandoDesde: null,
                    naoLidas: 0,
                  }),
              });
            }
          }
        } else {
          registro.motivo =
            resultado.estado === 'incerta'
              ? 'Envio sem confirmação do WAHA.'
              : 'Envio recusado pelo WAHA.';
        }
        transaction.update(mensagem, registro);
        this.outbox.concluir(transaction, evento.eventId, agora);
        this.liberarLinha(
          transaction,
          evento,
          linha,
          resultado.estado === 'incerta' && ate > agora ? ate : agora,
          intervaloMs,
        );
      },
      { maxAttempts: 5 },
    );
  }

  private liberarLinha(
    transaction: Transaction,
    evento: EnvioEvento,
    linha: z.output<typeof linhaSchema> | null,
    aPartirDe: Date,
    intervaloMs: number,
  ) {
    if (linha?.envioEmCurso?.eventId === evento.eventId) {
      this.linhas.liberar(
        transaction,
        evento.empresaId,
        evento.linhaId,
        new Date(aPartirDe.getTime() + intervaloMs),
      );
    }
  }
}
