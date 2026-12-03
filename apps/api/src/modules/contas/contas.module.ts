import { Module } from '@nestjs/common';
import { AcessoModule } from '../acesso/index.js';
import { ContasService } from './application/contas.service.js';
import { ContasController } from './contas.controller.js';
import { PerfisModule } from './perfis.module.js';

@Module({
  imports: [AcessoModule, PerfisModule],
  providers: [ContasService],
  controllers: [ContasController],
})
export class ContasModule {}
