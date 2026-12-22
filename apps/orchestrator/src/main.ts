import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { OrchestratorErrorResponseDto } from './common/errors/error-response.dto';
import { zodToOpenApi } from './common/zod-to-openapi';
import {
  configureFastifyPlatform,
  createOrchestratorApplication,
} from './platform/http-platform';
import { registerRawRoutes } from './raw-routes/register-raw-routes';
import { secretHeaderName } from './security/shared-secret.guard';

async function bootstrap() {
  const app = await createOrchestratorApplication(AppModule);
  const config = app.get(ConfigService);
  await configureFastifyPlatform(app);

  if (!config.get<string>('app.sharedSecret')) {
    throw new Error(
      'The orchestrator API needs a shared secret. The Docker entrypoint creates one automatically; bare local runs should set ORCHESTRATOR_SHARED_SECRET.',
    );
  }

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Rebroid Orchestrator')
    .setDescription(
      'Internal API for Android devices and runtime orchestration.',
    )
    .setVersion('0.1.0')
    .addTag('devices')
    .addTag('app-lifecycle')
    .addTag('app-runtime')
    .addTag('app-viewer')
    .addTag('apk-uploads')
    .addTag('backups')
    .addTag('network-policies')
    .addTag('egress-gateways')
    .addTag('platform-docker')
    .addTag('platform-container-images')
    .addTag('platform-display-sidecar')
    .addTag('virtual-machines')
    .addTag('virtual-machines-hosts')
    .addTag('platform-system-resources')
    .addTag('platform-security-audit')
    .addTag('settings')
    .addTag('features')
    .addTag('events')
    .addTag('health')
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: secretHeaderName,
        description:
          'Shared secret required when ORCHESTRATOR_SHARED_SECRET is configured.',
      },
      'orchestrator-secret',
    )
    .addSecurityRequirements('orchestrator-secret')
    .build();

  if (config.get<boolean>('app.enableApiDocs')) {
    const document = SwaggerModule.createDocument(app, swaggerConfig, {
      extraModels: [OrchestratorErrorResponseDto],
      standardSchemaConverter: zodToOpenApi,
    });
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  await registerRawRoutes(app);
  app.enableShutdownHooks();

  const port = config.getOrThrow<number>('app.port');
  await app.listen(port, config.getOrThrow<string>('app.bindHost'));
}

void bootstrap();
