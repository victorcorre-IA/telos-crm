import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  trocarSenhaProvisoriaSchema,
  type TrocarSenhaProvisoria as DadosTroca,
} from '@telos/contracts';
import { ZodValidationPipe } from '../../infra/zod-validation.pipe.js';
import {
  ContaEmConflito,
  ContaNaoEncontrada,
  ContaSemPermissao,
} from '../contas/index.js';
import { TrocarSenhaProvisoria } from './application/trocar-senha-provisoria.js';
import {
  FirebaseAuthGuard,
  PermiteSenhaProvisoria,
  type RequisicaoAutenticada,
} from './firebase-auth.guard.js';
import { CredencialInvalida } from './infra/firebase-contas.client.js';

@Controller('acesso')
@UseGuards(FirebaseAuthGuard)
export class AcessoController {
  constructor(
    @Inject(TrocarSenhaProvisoria)
    private readonly trocar: TrocarSenhaProvisoria,
  ) {}

  @Get('sessao')
  @Header('Cache-Control', 'no-store')
  consultarSessao(@Req() request: RequisicaoAutenticada) {
    return request.sessao;
  }

  @Post('trocar-senha')
  @PermiteSenhaProvisoria()
  @HttpCode(204)
  async trocarSenha(
    @Req() request: RequisicaoAutenticada,
    @Body(new ZodValidationPipe(trocarSenhaProvisoriaSchema))
    entrada: DadosTroca,
  ) {
    try {
      await this.trocar.executar(request.sessao, request.uid, entrada);
    } catch (erro) {
      if (erro instanceof CredencialInvalida)
        throw new UnauthorizedException('Confira a senha atual.');
      if (
        erro instanceof ContaSemPermissao ||
        erro instanceof ContaNaoEncontrada
      )
        throw new ForbiddenException('Acesso indisponível.');
      if (erro instanceof ContaEmConflito)
        throw new ConflictException(
          'A troca está em andamento. Tente novamente em instantes.',
        );
      throw new ServiceUnavailableException(
        'Troca de senha indisponível. Tente de novo.',
      );
    }
  }
}
