import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConversasModule } from '../conversas/index.js';
import { EventosModule } from '../eventos/index.js';
import { MODELO_IA } from './application/modelo-ia.js';
import { ProcessarTurnoIa } from './application/processar-turno-ia.js';
import { ProcessarPassagem } from './application/processar-passagem.js';
import { RecuperarTurnosIa } from './application/recuperar-turnos-ia.js';
import { IaInternaController } from './ia-interna.controller.js';
import { IaPersistenciaModule } from './ia-persistencia.module.js';
import { modeloLocal } from './infra/modelo-local.js';
import { modeloVertex } from './infra/modelo-vertex.js';
import { TurnosRepository } from './infra/turnos.repository.js';

@Module({
  imports: [ConversasModule, EventosModule, IaPersistenciaModule],
  controllers: [IaInternaController],
  providers: [
    TurnosRepository,
    ProcessarTurnoIa,
    ProcessarPassagem,
    RecuperarTurnosIa,
    {
      provide: MODELO_IA,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const projeto = config.getOrThrow<string>('FIREBASE_PROJECT_ID');
        if (projeto.startsWith('demo-')) return modeloLocal;
        return modeloVertex(
          projeto,
          config.getOrThrow<string>('TELOS_VERTEX_LOCALIZACAO'),
          config.getOrThrow<string>('TELOS_VERTEX_MODELO'),
        );
      },
    },
  ],
})
export class IaModule {}
