import type { NestExpressApplication } from '@nestjs/platform-express';
import { securityHeaders } from './security-headers.js';

/** Settings shared by the server and the tests. */
export function configureApp(app: NestExpressApplication): void {
  // How many proxies may be believed about the client's IP address.
  app.set('trust proxy', Number(process.env.TRUST_PROXY || 0));
  app.disable('x-powered-by');
  app.use(securityHeaders);
  // Set in the Docker image. In development Vite serves the pages instead.
  if (process.env.FRONTEND_DIR) app.useStaticAssets(process.env.FRONTEND_DIR);
  app.setGlobalPrefix('api');
}
