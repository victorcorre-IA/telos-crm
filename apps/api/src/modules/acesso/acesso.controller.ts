import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common';
import {
  FirebaseAuthGuard,
  type RequisicaoAutenticada,
} from './firebase-auth.guard.js';

@Controller('acesso')
export class AcessoController {
  @Get('sessao')
  @Header('Cache-Control', 'no-store')
  @UseGuards(FirebaseAuthGuard)
  consultarSessao(@Req() request: RequisicaoAutenticada) {
    return request.sessao;
  }
}
