import { Module } from '@nestjs/common';
import { PerfisRepository } from './infra/perfis.repository.js';

@Module({ providers: [PerfisRepository], exports: [PerfisRepository] })
export class PerfisModule {}
