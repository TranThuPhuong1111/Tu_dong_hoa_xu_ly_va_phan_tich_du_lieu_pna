import { Global, Module } from '@nestjs/common';
import { PipelineClient } from './pipeline.client.js';
import { RetentionService } from './retention.service.js';
import { StorageService } from './storage.service.js';

@Global()
@Module({
  providers: [StorageService, PipelineClient, RetentionService],
  exports: [StorageService, PipelineClient],
})
export class StorageModule {}
