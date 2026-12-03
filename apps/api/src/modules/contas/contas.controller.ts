import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import {
  criarAtendenteSchema,
  criarEmpresaSchema,
  documentoIdSchema,
  mudarPapelSchema,
  type CriarAtendente,
  type CriarEmpresa,
  type PapelAtendente,
} from '@telos/contracts';
import { ZodValidationPipe } from '../../infra/zod-validation.pipe.js';
import {
  FirebaseAuthGuard,
  type RequisicaoAutenticada,
} from '../acesso/index.js';
import { ContasService } from './application/contas.service.js';
import {
  ContaEmConflito,
  ContaNaoEncontrada,
  ContaSemPermissao,
} from './domain/erros.js';

const idPipe = new ZodValidationPipe(documentoIdSchema);

@Controller('contas')
@UseGuards(FirebaseAuthGuard)
export class ContasController {
  constructor(@Inject(ContasService) private readonly contas: ContasService) {}

  @Get('empresas')
  listarEmpresas(@Req() request: RequisicaoAutenticada) {
    return this.executar(this.contas.listarEmpresas(request.sessao));
  }

  @Post('empresas')
  criarEmpresa(
    @Req() request: RequisicaoAutenticada,
    @Body(new ZodValidationPipe(criarEmpresaSchema)) entrada: CriarEmpresa,
  ) {
    return this.executar(
      this.contas.criarEmpresa(request.sessao, request.uid, entrada),
    );
  }

  @Get('empresas/:empresaId/atendentes')
  listarAtendentes(
    @Req() request: RequisicaoAutenticada,
    @Param('empresaId', idPipe) empresaId: string,
  ) {
    return this.executar(
      this.contas.listarAtendentes(request.sessao, empresaId),
    );
  }

  @Post('empresas/:empresaId/atendentes')
  criarAtendente(
    @Req() request: RequisicaoAutenticada,
    @Param('empresaId', idPipe) empresaId: string,
    @Body(new ZodValidationPipe(criarAtendenteSchema)) entrada: CriarAtendente,
  ) {
    return this.executar(
      this.contas.criarAtendente(
        request.sessao,
        request.uid,
        empresaId,
        entrada,
      ),
    );
  }

  @Post('empresas/:empresaId/atendentes/:uid/desativar')
  @HttpCode(204)
  desativar(
    @Req() request: RequisicaoAutenticada,
    @Param('empresaId', idPipe) empresaId: string,
    @Param('uid', idPipe) uid: string,
  ) {
    return this.executar(this.contas.desativar(request.sessao, empresaId, uid));
  }

  @Patch('empresas/:empresaId/atendentes/:uid/papel')
  @HttpCode(204)
  mudarPapel(
    @Req() request: RequisicaoAutenticada,
    @Param('empresaId', idPipe) empresaId: string,
    @Param('uid', idPipe) uid: string,
    @Body(new ZodValidationPipe(mudarPapelSchema))
    { papel }: { papel: PapelAtendente },
  ) {
    return this.executar(
      this.contas.mudarPapel(request.sessao, empresaId, uid, papel),
    );
  }

  private async executar<T>(acao: Promise<T>): Promise<T> {
    try {
      return await acao;
    } catch (erro) {
      if (erro instanceof ContaSemPermissao)
        throw new ForbiddenException('Acesso indisponível.');
      if (erro instanceof ContaNaoEncontrada)
        throw new NotFoundException('Empresa ou Atendente não encontrado.');
      if (erro instanceof ContaEmConflito)
        throw new ConflictException(
          'A conta já existe ou foi alterada. Atualize a lista e tente de novo.',
        );
      throw new ServiceUnavailableException(
        'Operação de Contas indisponível. Tente de novo.',
      );
    }
  }
}
