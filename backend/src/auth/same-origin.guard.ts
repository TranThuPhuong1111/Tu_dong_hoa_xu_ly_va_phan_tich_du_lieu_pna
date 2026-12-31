import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

const READ_ONLY = ['GET', 'HEAD', 'OPTIONS'];

const originOf = (url: string | undefined): string | null =>
  url && URL.canParse(url) ? new URL(url).origin : null;

function fromOwnPages(req: Request): boolean {
  // Pages cannot set or change this header. Browsers send it over HTTPS and on localhost.
  const site = req.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';
  const origin = req.get('origin');
  // Browsers always send Origin with a request that changes data. Other programs do not,
  // and they hold no one's cookies.
  if (!origin) return true;
  return (
    URL.canParse(origin) &&
    (new URL(origin).host === req.get('host') ||
      originOf(origin) === originOf(process.env.APP_URL))
  );
}

/**
 * Stops other websites from sending requests through a visitor's browser (CSRF). SameSite
 * cookies alone do not protect login, which needs no cookie, or requests from subdomains.
 */
@Injectable()
export class SameOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (READ_ONLY.includes(req.method) || fromOwnPages(req)) return true;
    throw new ForbiddenException(
      'Yêu cầu bị từ chối vì được gửi từ một trang web khác.',
    );
  }
}
