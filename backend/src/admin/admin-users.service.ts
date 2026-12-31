import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.module.js';
import type { AuthUser } from '../auth/decorators.js';
import type { Role, User } from '../users/user.entity.js';
import type { UpdateUserDto } from './dto.js';

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: User['status'];
  provider: 'password' | 'google';
  createdAt: Date;
  lastLoginAt: Date | null;
  jobCount: number;
}

const SELECT_USERS = `
  SELECT u.id, u.email, u.name, u.role, u.status,
         CASE WHEN u.password_hash IS NULL THEN 'google' ELSE 'password' END AS "provider",
         u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt",
         (SELECT count(*)::int FROM jobs WHERE owner_id = u.id) AS "jobCount"
  FROM users u`;

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly db: DataSource,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<AdminUser[]> {
    return this.db.query(`${SELECT_USERS} ORDER BY u.created_at DESC, u.id`);
  }

  async update(
    actor: AuthUser,
    id: string,
    change: UpdateUserDto,
    ip?: string,
  ): Promise<AdminUser> {
    if (!change.status && !change.role) {
      throw new BadRequestException('Chưa có thay đổi nào.');
    }
    if (id === actor.id) {
      throw new BadRequestException(
        'Không thể tự khóa hoặc đổi vai trò của chính mình.',
      );
    }

    const { before, after } = await this.db.transaction(async (tx) => {
      // Locking both rows means two admins demoting each other cannot both succeed.
      const rows: Pick<User, 'id' | 'role' | 'status'>[] = await tx.query(
        `SELECT id, role, status FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
        [[actor.id, id]],
      );
      const admin = rows.find((row) => row.id === actor.id);
      if (admin?.role !== 'admin' || admin.status !== 'active') {
        throw new ForbiddenException(
          'Bạn không có quyền thực hiện thao tác này.',
        );
      }
      const before = rows.find((row) => row.id === id);
      if (!before) throw new NotFoundException('Không tìm thấy người dùng.');

      const role = change.role ?? before.role;
      const status = change.status ?? before.status;
      if (role === 'admin' && status === 'locked') {
        throw new BadRequestException(
          'Tài khoản admin không thể ở trạng thái khóa. Hãy gỡ quyền admin hoặc mở khóa trước.',
        );
      }
      await tx.query(`UPDATE users SET role = $2, status = $3 WHERE id = $1`, [
        id,
        role,
        status,
      ]);
      if (status === 'locked') {
        await tx.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
      }
      const [after]: AdminUser[] = await tx.query(
        `${SELECT_USERS} WHERE u.id = $1`,
        [id],
      );
      return { before, after };
    });

    const target = { targetType: 'user', targetId: id, ip };
    if (after.status !== before.status) {
      await this.audit.log(
        actor.id,
        after.status === 'locked' ? 'user_lock' : 'user_unlock',
        { ...target, targetLabel: after.email },
      );
    }
    if (after.role !== before.role) {
      await this.audit.log(actor.id, 'user_role', {
        ...target,
        targetLabel: `${after.email} → ${after.role === 'admin' ? 'Admin' : 'User'}`,
      });
    }
    return after;
  }
}
