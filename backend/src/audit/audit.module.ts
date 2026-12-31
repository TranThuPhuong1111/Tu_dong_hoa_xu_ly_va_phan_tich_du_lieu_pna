import { Global, Injectable, Module } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, type AuditAction } from './audit-log.entity.js';

export interface AuditDetails {
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  ip?: string;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog) private readonly logs: Repository<AuditLog>,
  ) {}

  async log(
    actorId: string | null,
    action: AuditAction,
    details: AuditDetails = {},
  ): Promise<void> {
    await this.logs.insert({ actorId, action, ...details });
  }
}

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
