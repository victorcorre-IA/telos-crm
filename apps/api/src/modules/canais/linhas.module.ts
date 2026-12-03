import { Module } from '@nestjs/common';
import { LinhasRepository } from './infra/linhas.repository.js';
import { WahaEnvioClient } from './infra/waha-envio.client.js';

@Module({
  providers: [LinhasRepository, WahaEnvioClient],
  exports: [LinhasRepository, WahaEnvioClient],
})
export class LinhasModule {}
