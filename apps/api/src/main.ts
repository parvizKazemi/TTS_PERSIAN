import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.enableCors({
    origin: true,
    credentials: true,
  });
  app.setGlobalPrefix('api/v1');

  const port = Number(process.env.PORT ?? 4100);
  await app.listen(port);
  console.log(`PersianTTS NestJS API listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
