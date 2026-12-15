import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AppModule } from './app.module';
import { setupSwagger } from './swagger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // The web UI (built from web/ into public/) is served at /. It uses hash
  // routes (/#/claims), so it never collides with API paths like /claims.
  const webDir = join(process.cwd(), 'public');
  if (existsSync(webDir)) app.useStaticAssets(webDir);
  app.enableShutdownHooks();
  setupSwagger(app);

  // Render (and most PaaS) inject PORT; bind on all interfaces inside the container.
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  Logger.log(`Listening on :${port} (docs at /docs)`, 'Bootstrap');
}

void bootstrap();
