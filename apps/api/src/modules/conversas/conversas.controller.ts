import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  assumirConversaSchema,
  documentoIdSchema,
  responderConversaSchema,
  type AssumirConversa,
  type ResponderConversa,
} from '@telos/contracts';
import { withDeadline } from '../../infra/deadline.js';
import { ZodValidationPipe } from '../../infra/zod-validation.pipe.js';
import {
  FirebaseAuthGuard,
  type RequisicaoAutenticada,
} from '../acesso/index.js';
import { ContaSemPermissao } from '../contas/index.js';
import { CloudTasksEnvios } from '../eventos/index.js';
import { DespacharEnvios } from './application/despachar-envios.js';
import {
  ConversaEmConflito,
  ConversaNaoEncontrada,
  ConversaSemPermissao,
  OptOutAtivo,
} from './domain/erros.js';
import { AtendimentoHumanoRepository } from './infra/atendimento-humano.repository.js';

const idPipe = new ZodValidationPipe(documentoIdSchema);

@Controller('conversas')
@UseGuards(FirebaseAuthGuard)
export class ConversasController {
  constructor(
    @Inject(AtendimentoHumanoRepository)
    private readonly atendimento: AtendimentoHumanoRepository,
    @Inject(DespacharEnvios) private readonly despachar: DespacharEnvios,
    @Inject(CloudTasksEnvios) private readonly tasks: CloudTasksEnvios,
  ) {}

  @Post(':id/assumir')
  @HttpCode(204)
  async assumir(
    @Req() req: RequisicaoAutenticada,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(assumirConversaSchema))
    esperado: AssumirConversa,
  ) {
    const { empresaId, ator } = this.sessao(req);
    const prazo = await this.executar(
      this.atendimento.assumir(empresaId, id, ator, esperado, new Date()),
    );
    if (prazo) await this.tasks.publicarDistribuicao(prazo);
  }

  @Get(':id/mensagens')
  @Header('Cache-Control', 'no-store')
  mensagens(
    @Req() req: RequisicaoAutenticada,
    @Param('id', idPipe) id: string,
    @Query('antes', new ZodValidationPipe(documentoIdSchema.optional()))
    antes?: string,
  ) {
    const { empresaId, ator } = this.sessao(req);
    return this.executar(
      this.atendimento.mensagens(empresaId, id, ator, antes),
    );
  }

  @Post(':id/devolver-ao-bot')
  @HttpCode(204)
  devolverAoBot(
    @Req() req: RequisicaoAutenticada,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(assumirConversaSchema))
    esperado: AssumirConversa,
  ) {
    const { empresaId, ator } = this.sessao(req);
    return this.executar(
      this.atendimento.devolverAoBot(empresaId, id, ator, esperado),
    );
  }

  @Post(':id/responder')
  @HttpCode(202)
  async responder(
    @Req() req: RequisicaoAutenticada,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(responderConversaSchema))
    entrada: ResponderConversa,
  ) {
    const { empresaId, ator } = this.sessao(req);
    const { mensagemId, evento } = await this.executar(
      this.atendimento.enfileirar(empresaId, id, ator, entrada, new Date()),
    );
    if (evento) await this.despachar.agendar(evento);
    return { mensagemId };
  }

  private sessao(req: RequisicaoAutenticada) {
    if (req.sessao.papel === 'equipeTelos')
      throw new ForbiddenException('Acesso à Conversa indisponível.');
    return {
      empresaId: req.sessao.empresaId,
      ator: {
        uid: req.uid,
        papel: req.sessao.papel,
        revisaoAcesso: req.sessao.revisaoAcesso ?? 0,
      },
    };
  }

  private async executar<T>(operacao: Promise<T>) {
    try {
      return await withDeadline(operacao, 8_000);
    } catch (erro) {
      if (erro instanceof OptOutAtivo)
        throw new ConflictException({
          codigo: 'OPT_OUT',
          message: 'O Contato pediu para interromper os envios.',
        });
      if (erro instanceof ConversaEmConflito)
        throw new ConflictException(
          'A Conversa mudou. Atualize e tente novamente.',
        );
      if (erro instanceof ConversaNaoEncontrada)
        throw new NotFoundException('Conversa não encontrada.');
      if (
        erro instanceof ConversaSemPermissao ||
        erro instanceof ContaSemPermissao
      )
        throw new ForbiddenException('Acesso à Conversa indisponível.');
      throw erro;
    }
  }
}
