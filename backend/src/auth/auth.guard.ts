import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuditService } from '../audit/audit.module.js';
import type { Role } from '../users/user.entity.js';
import { toAuthUser } from './auth.service.js';
import { IS_PUBLIC, ROLES, type AuthenticatedRequest } from './decorators.js';
import { readSessionCookie } from './session-cookie.js';
import { SessionsService } from './sessions.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = readSessionCookie(req);
    const user = token ? await this.sessions.findUser(token) : null;
    if (!user) throw new UnauthorizedException('Vui lòng đăng nhập.');
    req.user = toAuthUser(user);

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, targets);
    if (roles && !roles.includes(user.role)) {
      await this.audit.log(user.id, 'access_denied', {
        targetType: 'route',
        targetLabel: `${req.method} ${req.path}`,
        ip: req.ip,
      });
      throw new ForbiddenException(
        'Bạn không có quyền thực hiện thao tác này.',
      );
    }
    return true;
  }
}
