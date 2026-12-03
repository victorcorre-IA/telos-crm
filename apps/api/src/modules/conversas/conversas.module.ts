import { Module } from '@nestjs/common';
import { AcessoModule } from '../acesso/index.js';
import { LinhasModule } from '../canais/index.js';
import { PerfisModule } from '../contas/index.js';
import { EventosModule } from '../eventos/index.js';
import { IaPersistenciaModule } from '../ia/index.js';
import { DespacharEnvios } from './application/despachar-envios.js';
import { ProcessarEnvio } from './application/processar-envio.js';
import { RegistrarMensagemRecebida } from './application/registrar-mensagem-recebida.js';
import { ConversasController } from './conversas.controller.js';
import { EnviosController } from './envios.controller.js';
import { AtendimentoHumanoRepository } from './infra/atendimento-humano.repository.js';
import { ConversasDistribuicaoRepository } from './infra/conversas-distribuicao.repository.js';
import { ConversasIaRepository } from './infra/conversas-ia.repository.js';
import { ConversasRepository } from './infra/conversas.repository.js';
import { EnviosRepository } from './infra/envios.repository.js';
import { FilaDeEnvio } from './infra/fila-de-envio.js';
import { PassagensRepository } from './infra/passagens.repository.js';
import { PrazoDevolucao } from './infra/prazo-devolucao.js';

@Module({
  imports: [
    AcessoModule,
    EventosModule,
    LinhasModule,
    PerfisModule,
    IaPersistenciaModule,
  ],
  controllers: [ConversasController, EnviosController],
  providers: [
    RegistrarMensagemRecebida,
    ConversasRepository,
    ConversasDistribuicaoRepository,
    ConversasIaRepository,
    AtendimentoHumanoRepository,
    EnviosRepository,
    FilaDeEnvio,
    PassagensRepository,
    ProcessarEnvio,
    DespacharEnvios,
    PrazoDevolucao,
  ],
  exports: [
    RegistrarMensagemRecebida,
    ConversasDistribuicaoRepository,
    ConversasIaRepository,
    DespacharEnvios,
    PassagensRepository,
    PrazoDevolucao,
  ],
})
export class ConversasModule {}
