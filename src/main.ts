import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const logger = new Logger('Bootstrap');
  const port = Number(config.get<number>('port') ?? 4000);
  const corsOrigins = config.get<string[]>('corsOrigins') ?? [
    'http://localhost:5173',
  ];

  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: corsOrigins.includes('*') ? true : corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('HYDROFLEET API')
    .setDescription(
      'Fleet intelligence, heavy-truck energy simulation and green hydrogen transition API. All data is synthetic demonstration data.',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document);

  await app.listen(port, '0.0.0.0');
  logger.log(`HYDROFLEET API listening on http://localhost:${port}/api/v1`);
  logger.log(`Swagger documentation at http://localhost:${port}/docs`);
  logger.warn(
    'Demo mode: synthetic data. Proposed and simulated hydrogen stations are not operational infrastructure.',
  );
}

void bootstrap();
