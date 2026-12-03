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
import { ProcessarTurnoIa } from './application/processar-turno-ia.js';
import { ProcessarPassagem } from './application/processar-passagem.js';
import { RecuperarTurnosIa } from './application/recuperar-turnos-ia.js';

@Controller('interno/ia')
@UseGuards(EnviosOidcGuard)
export class IaInternaController {
  constructor(
    @Inject(ProcessarTurnoIa) private readonly processar: ProcessarTurnoIa,
    @Inject(ProcessarPassagem)
    private readonly processarPassagem: ProcessarPassagem,
    @Inject(RecuperarTurnosIa)
    private readonly recuperarTurnos: RecuperarTurnosIa,
  ) {}

  @Post('recuperar')
  @HttpCode(204)
  async recuperar() {
    await this.recuperarTurnos.executar();
  }

  @Post(':eventId')
  @HttpCode(204)
  async processarEvento(
    @Param('eventId', new ZodValidationPipe(documentoIdSchema)) eventId: string,
  ) {
    await this.processar.executar(eventId);
  }

  @Post('passagens/:eventId')
  @HttpCode(204)
  async passagem(
    @Param('eventId', new ZodValidationPipe(documentoIdSchema)) eventId: string,
  ) {
    await this.processarPassagem.executar(eventId);
  }
}
