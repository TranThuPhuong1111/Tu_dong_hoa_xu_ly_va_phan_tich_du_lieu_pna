import type { NextFunction, Request, Response } from 'express';
import { isDevelopment } from './env.js';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // No inline scripts: text a user manages to sneak in as HTML still cannot run code.
  "script-src 'self'",
  // The approved design uses style attributes, and the printed report a <style> element.
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.set({
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    // For browsers that do not know frame-ancestors.
    'X-Frame-Options': 'DENY',
    // Password reset links hold a token that other websites must not see.
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  if (!isDevelopment()) {
    res.set('Strict-Transport-Security', 'max-age=31536000');
  }
  // Keeps answers about one person out of caches on shared computers and proxies.
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
}
