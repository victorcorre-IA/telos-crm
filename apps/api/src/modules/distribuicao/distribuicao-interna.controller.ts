import {
  Controller,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { documentoIdSchema } from '@telos/contracts';
import { ZodValidationPipe } from '../../infra/zod-validation.pipe.js';
import { EnviosOidcGuard } from '../eventos/index.js';
import { ProcessarDistribuicao } from './application/processar-distribuicao.js';
import { RecuperarDistribuicoes } from './application/recuperar-distribuicoes.js';

@Controller('interno/distribuicao')
@UseGuards(EnviosOidcGuard)
export class DistribuicaoInternaController {
  constructor(
    @Inject(ProcessarDistribuicao)
    private readonly processar: ProcessarDistribuicao,
    @Inject(RecuperarDistribuicoes)
    private readonly recuperarPendentes: RecuperarDistribuicoes,
  ) {}

  @Post('recuperar')
  @HttpCode(204)
  async recuperar() {
    await this.recuperarPendentes.executar();
  }

  @Post(':eventId')
  @HttpCode(204)
  async distribuir(
    @Param('eventId', new ZodValidationPipe(documentoIdSchema)) eventId: string,
  ) {
    await this.processar.executar(eventId);
  }
}
