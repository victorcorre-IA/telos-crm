import { Module } from '@nestjs/common';
import { ConversasModule } from '../conversas/index.js';
import { ReceberWebhookWaha } from './application/receber-webhook-waha.js';
import { LinhaWebhookRepository } from './infra/linha-webhook.repository.js';
import { WahaHmacGuard } from './waha-hmac.guard.js';
import { WebhookWahaController } from './webhook-waha.controller.js';

@Module({
  imports: [ConversasModule],
  controllers: [WebhookWahaController],
  providers: [ReceberWebhookWaha, LinhaWebhookRepository, WahaHmacGuard],
})
export class CanaisModule {}
