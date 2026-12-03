import { Module } from '@nestjs/common';
import { EventosModule } from '../eventos/index.js';
import { RajadasRepository } from './infra/rajadas.repository.js';

@Module({
  imports: [EventosModule],
  providers: [RajadasRepository],
  exports: [RajadasRepository],
})
export class IaPersistenciaModule {}
