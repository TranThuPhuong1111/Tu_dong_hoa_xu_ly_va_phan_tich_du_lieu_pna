import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule);
// How many proxies may be believed about the client's IP address.
app.set('trust proxy', Number(process.env.TRUST_PROXY || 0));
app.setGlobalPrefix('api');
app.enableShutdownHooks();
await app.listen(process.env.PORT ?? 3000);
