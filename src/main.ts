import {
  onShutdown,
  shutdownTelemetry,
} from '@lib-infrastructure/observability/register';
import { JsonLogger } from '@lib-infrastructure/observability';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Transport, type MicroserviceOptions } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { startRabbitMQ } from '@lib-infrastructure/rabbitmq';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    abortOnError: false,
    logger: new JsonLogger(),
  });
  onShutdown(async () => {
    try {
      await app.close();
    } finally {
      await shutdownTelemetry();
    }
  });
  try {
    const config = app.get(ConfigService);
    app.connectMicroservice<MicroserviceOptions>({
      transport: Transport.TCP,
      options: {
        host: config.get<string>('AUTHORIZATION_HOST', '127.0.0.1'),
        port: Number(config.get<string>('PORT', '4003')),
      },
    });
    await app.init();
    await startRabbitMQ(app);
    await app.startAllMicroservices();
  } catch (error) {
    await app.close();
    throw error;
  }
}
void bootstrap().catch(async () => {
  new JsonLogger().error(
    'Authorization startup failed; check configuration and dependency availability',
  );
  await shutdownTelemetry();
  process.exitCode = 1;
});
