import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { json, type NextFunction, type Request, type Response } from 'express';
import { AppModule } from './app.module.js';
import { auth } from './auth/auth.js';

async function bootstrap() {
  // Body parsing is off so Better Auth can read its own raw requests.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });

  // Behind a proxy or CDN, count clients by their real address, not the proxy's. Set
  // TRUST_PROXY to how many proxies sit in front (e.g. 1). Leave it unset when none do:
  // trusting the header without a proxy lets anyone dodge the rate limits by faking it.
  if (process.env.TRUST_PROXY) {
    const hops = Number(process.env.TRUST_PROXY);
    app.set('trust proxy', Number.isNaN(hops) ? process.env.TRUST_PROXY : hops);
  }

  const origins = (process.env.TRUSTED_ORIGINS ?? 'http://localhost:3001')
    .split(',')
    .map((o) => o.trim());
  app.enableCors({ origin: origins, credentials: true });

  // Auth routes (/api/auth/*) are served by Better Auth, ahead of Nest routing.
  const authHandler = toNodeHandler(auth);
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!req.originalUrl.startsWith('/api/auth')) return next();
    // Better Auth rate-limits by the forwarded address. Replace whatever the client sent with
    // the address Express worked out (which honours TRUST_PROXY), so it can't be faked.
    if (req.ip) req.headers['x-forwarded-for'] = req.ip;
    return authHandler(req, res);
  });
  // Keep the raw body: payment webhooks are signed over the exact bytes.
  app.use(
    json({
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
