import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configurarHttp } from './http.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  rawBody: true,
  logger: ['log', 'warn', 'error'],
  bufferLogs: true,
});
configurarHttp(app);
app.enableShutdownHooks();
const config = app.get(ConfigService);
await app.listen(
  config.getOrThrow<number>('PORT'),
  config.getOrThrow<string>('TELOS_API_HOST'),
);
