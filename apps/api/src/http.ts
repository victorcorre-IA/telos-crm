import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';

export function configurarHttp(app: NestExpressApplication) {
  const config = app.get(ConfigService);
  app.enableCors({ origin: config.getOrThrow<string>('WEB_ORIGIN') });
  app.useBodyParser('json', { limit: '256kb' });
}
