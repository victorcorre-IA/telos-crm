import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateConfig } from './config/env.js';
import { FirebaseModule } from './infra/firebase.module.js';
import { HealthController } from './infra/health.controller.js';
import { AcessoModule } from './modules/acesso/index.js';
import { ContasModule } from './modules/contas/contas.module.js';
import { DistribuicaoModule } from './modules/distribuicao/index.js';
import { CanaisModule } from './modules/canais/canais.module.js';
import { IaModule } from './modules/ia/ia.module.js';

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateConfig }),
    FirebaseModule,
    CanaisModule,
    AcessoModule,
    ContasModule,
    DistribuicaoModule,
    IaModule,
  ],
})
export class AppModule {}
