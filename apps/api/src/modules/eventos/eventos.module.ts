import { Module } from '@nestjs/common';
import { OutboxRepository } from './infra/outbox.repository.js';

@Module({ providers: [OutboxRepository], exports: [OutboxRepository] })
export class EventosModule {}
