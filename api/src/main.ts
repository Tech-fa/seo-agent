import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { LISTEN_HOST, resolvePort } from './config/app.config';

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  const port = resolvePort();
  await app.listen(port, LISTEN_HOST);
}

if (require.main === module) {
  void bootstrap();
}