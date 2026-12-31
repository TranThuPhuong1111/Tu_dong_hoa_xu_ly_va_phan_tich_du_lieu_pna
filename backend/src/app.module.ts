import { Module } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminModule } from './admin/admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { HealthController } from './core/health.controller.js';
import { validationPipe } from './core/validation.pipe.js';
import { dataSourceOptions } from './database/data-source.js';
import { FilesModule } from './files/files.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { StorageModule } from './storage/storage.module.js';
import { TicketsModule } from './tickets/tickets.module.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({ ...dataSourceOptions(), autoLoadEntities: true }),
    }),
    AuditModule,
    AuthModule,
    AdminModule,
    StorageModule,
    FilesModule,
    JobsModule,
    TicketsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_PIPE, useFactory: validationPipe }],
})
export class AppModule {}
