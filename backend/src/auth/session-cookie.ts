import type { CookieOptions, Request, Response } from 'express';
import { isDevelopment } from '../core/env.js';

const COOKIE = 'sid';

const options = (): CookieOptions => ({
  httpOnly: true,
  // Lax keeps the cookie off POST, PATCH and DELETE requests coming from other sites.
  sameSite: 'lax',
  secure: !isDevelopment(),
  path: '/',
});

export const readSessionCookie = (req: Request): string | undefined =>
  req.headers.cookie
    ?.split('; ')
    .find((pair) => pair.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);

/** Without `expires` the browser drops the cookie when it closes. */
export const setSessionCookie = (
  res: Response,
  token: string,
  expires?: Date,
): void => {
  res.cookie(COOKIE, token, { ...options(), expires });
};

export const clearSessionCookie = (res: Response): void => {
  res.clearCookie(COOKIE, options());
};
