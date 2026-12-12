import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { LISTEN_HOST, resolveAppHome, resolvePort } from './config/app.config';
import {
  assertSecretsFileSafe,
  ensureSecretsFile,
} from './core/connections/secrets';

export async function bootstrap(): Promise<void> {
  const appHome = resolveAppHome();
  assertSecretsFileSafe(appHome);
  ensureSecretsFile(appHome);
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  const port = resolvePort();
  await app.listen(port, LISTEN_HOST);
}

if (require.main === module) {
  void bootstrap();
}