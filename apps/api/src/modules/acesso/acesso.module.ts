import { Module } from '@nestjs/common';
import { PerfisModule } from '../contas/index.js';
import { AcessoController } from './acesso.controller.js';
import { SincronizarConta } from './application/sincronizar-conta.js';
import { TrocarSenhaProvisoria } from './application/trocar-senha-provisoria.js';
import { FirebaseAuthGuard } from './firebase-auth.guard.js';
import { FirebaseContasClient } from './infra/firebase-contas.client.js';

@Module({
  imports: [PerfisModule],
  controllers: [AcessoController],
  providers: [
    FirebaseAuthGuard,
    FirebaseContasClient,
    SincronizarConta,
    TrocarSenhaProvisoria,
  ],
  exports: [FirebaseAuthGuard, FirebaseContasClient, SincronizarConta],
})
export class AcessoModule {}
