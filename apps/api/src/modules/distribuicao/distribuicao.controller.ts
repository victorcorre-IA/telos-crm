import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  alterarCarteiraSchema,
  configurarAtendenteSchema,
  documentoIdSchema,
  plantaoSchema,
  type ConfigurarAtendente,
} from '@telos/contracts';
import { z } from 'zod';
import { ZodValidationPipe } from '../../infra/zod-validation.pipe.js';
import {
  FirebaseAuthGuard,
  type RequisicaoAutenticada,
} from '../acesso/index.js';
import { ContaNaoEncontrada, ContaSemPermissao } from '../contas/index.js';
import { ConversaNaoEncontrada } from '../conversas/index.js';
import { ConfigurarDistribuicao } from './application/configurar-distribuicao.js';

const idPipe = new ZodValidationPipe(documentoIdSchema);

@Controller('distribuicao')
@UseGuards(FirebaseAuthGuard)
export class DistribuicaoController {
  constructor(
    @Inject(ConfigurarDistribuicao)
    private readonly configuracao: ConfigurarDistribuicao,
  ) {}

  @Get('atendentes')
  @Header('Cache-Control', 'no-store')
  atendentes(@Req() req: RequisicaoAutenticada) {
    return this.executar(() => this.configuracao.atendentes(req.sessao));
  }

  @Get('carteira')
  @Header('Cache-Control', 'no-store')
  carteira(
    @Req() req: RequisicaoAutenticada,
    @Query(
      'visao',
      new ZodValidationPipe(z.enum(['todos', 'leads']).optional()),
    )
    visao?: 'todos' | 'leads',
    @Query('antes', new ZodValidationPipe(documentoIdSchema.optional()))
    antes?: string,
  ) {
    return this.executar(() =>
      this.configuracao.carteira(req.sessao, visao === 'leads', antes),
    );
  }

  @Patch('contatos/:id/carteira')
  @HttpCode(204)
  transferir(
    @Req() req: RequisicaoAutenticada,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(alterarCarteiraSchema))
    dados: z.infer<typeof alterarCarteiraSchema>,
  ) {
    return this.executar(() =>
      this.configuracao.transferir(req.sessao, id, dados.donoCarteiraId),
    );
  }

  @Patch('atendentes/:uid')
  @HttpCode(204)
  configurar(
    @Req() req: RequisicaoAutenticada,
    @Param('uid', idPipe) uid: string,
    @Body(new ZodValidationPipe(configurarAtendenteSchema))
    dados: ConfigurarAtendente,
  ) {
    return this.executar(() =>
      this.configuracao.configurar(req.sessao, uid, dados),
    );
  }

  @Get('meu-plantao')
  @Header('Cache-Control', 'no-store')
  meuPlantao(@Req() req: RequisicaoAutenticada) {
    return this.executar(() =>
      this.configuracao.meuPlantao(req.sessao, req.uid),
    );
  }

  @Patch('meu-plantao')
  @HttpCode(204)
  mudarPlantao(
    @Req() req: RequisicaoAutenticada,
    @Body(new ZodValidationPipe(plantaoSchema))
    dados: z.infer<typeof plantaoSchema>,
  ) {
    return this.executar(() =>
      this.configuracao.atualizarPlantao(req.sessao, req.uid, dados.plantao),
    );
  }

  private async executar<T>(operacao: () => Promise<T>) {
    try {
      return await operacao();
    } catch (erro) {
      if (
        erro instanceof ContaNaoEncontrada ||
        erro instanceof ConversaNaoEncontrada
      )
        throw new NotFoundException(
          'Contato ou Atendente indisponível nesta Empresa.',
        );
      if (erro instanceof ContaSemPermissao)
        throw new ForbiddenException('Acesso à Distribuição indisponível.');
      throw erro;
    }
  }
}
