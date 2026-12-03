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
import { DespacharEnvios } from './application/despachar-envios.js';
import { ProcessarEnvio } from './application/processar-envio.js';

@Controller('interno/envios')
@UseGuards(EnviosOidcGuard)
export class EnviosController {
  constructor(
    @Inject(ProcessarEnvio) private readonly processar: ProcessarEnvio,
    @Inject(DespacharEnvios) private readonly despachar: DespacharEnvios,
  ) {}

  @Post('recuperar')
  @HttpCode(204)
  async recuperar() {
    await this.despachar.recuperar();
  }

  @Post(':eventId')
  @HttpCode(204)
  async enviar(
    @Param('eventId', new ZodValidationPipe(documentoIdSchema)) eventId: string,
  ) {
    const adiado = await this.processar.executar(eventId);
    if (adiado) await this.despachar.agendar(adiado);
  }
}
