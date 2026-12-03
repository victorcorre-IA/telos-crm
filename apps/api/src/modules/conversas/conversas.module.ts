import { Module } from '@nestjs/common';
import { EventosModule } from '../eventos/index.js';
import { RegistrarMensagemRecebida } from './application/registrar-mensagem-recebida.js';
import { ConversasRepository } from './infra/conversas.repository.js';

@Module({
  imports: [EventosModule],
  providers: [RegistrarMensagemRecebida, ConversasRepository],
  exports: [RegistrarMensagemRecebida],
})
export class ConversasModule {}
