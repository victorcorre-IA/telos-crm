import { Module } from '@nestjs/common';
import { EnviosOidcGuard } from './envios-oidc.guard.js';
import { CloudTasksEnvios } from './infra/cloud-tasks-envios.js';
import { OutboxRepository } from './infra/outbox.repository.js';

@Module({
  providers: [OutboxRepository, CloudTasksEnvios, EnviosOidcGuard],
  exports: [OutboxRepository, CloudTasksEnvios, EnviosOidcGuard],
})
export class EventosModule {}
