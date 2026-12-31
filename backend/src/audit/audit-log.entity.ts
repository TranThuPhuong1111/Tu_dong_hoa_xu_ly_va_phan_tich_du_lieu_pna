import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Vietnamese labels for these codes are in docs/database.md. */
export type AuditAction =
  | 'register'
  | 'login'
  | 'logout'
  | 'access_denied'
  | 'job_create'
  | 'job_delete'
  | 'ticket_create';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryColumn('bigint', { generated: 'identity' })
  id: string;

  @Column('uuid', { name: 'actor_id', nullable: true })
  actorId: string | null;

  @Column('text')
  action: AuditAction;

  @Column('text', { name: 'target_type', nullable: true })
  targetType: string | null;

  @Column('text', { name: 'target_id', nullable: true })
  targetId: string | null;

  @Column('text', { name: 'target_label', default: '' })
  targetLabel: string;

  @Column('inet', { nullable: true })
  ip: string | null;
}
