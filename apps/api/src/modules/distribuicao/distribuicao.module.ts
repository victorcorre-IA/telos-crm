import { Module } from '@nestjs/common';
import { AcessoModule } from '../acesso/index.js';
import { PerfisModule } from '../contas/index.js';
import { ConversasModule } from '../conversas/index.js';
import { EventosModule } from '../eventos/index.js';
import { ConfigurarDistribuicao } from './application/configurar-distribuicao.js';
import { ProcessarDistribuicao } from './application/processar-distribuicao.js';
import { RecuperarDistribuicoes } from './application/recuperar-distribuicoes.js';
import { DistribuicaoInternaController } from './distribuicao-interna.controller.js';
import { DistribuicaoController } from './distribuicao.controller.js';
import { DistribuicaoRepository } from './infra/distribuicao.repository.js';
import { PresencaRepository } from './infra/presenca.repository.js';

@Module({
  imports: [AcessoModule, PerfisModule, ConversasModule, EventosModule],
  controllers: [DistribuicaoController, DistribuicaoInternaController],
  providers: [
    ConfigurarDistribuicao,
    ProcessarDistribuicao,
    RecuperarDistribuicoes,
    DistribuicaoRepository,
    PresencaRepository,
  ],
})
export class DistribuicaoModule {}
