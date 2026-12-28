import { orchestratorErrorResponseSchema } from '@rebroid/core/contracts/error-response';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { zodToOpenApi } from '@rebroid/core/contracts/openapi';
import { extraModelsOf } from '../common/zod-to-openapi';
import { secretHeaderName } from '../security/shared-secret.guard';

const config = new DocumentBuilder()
  .setTitle('Rebroid Orchestrator')
  .setDescription('Internal API for Android devices and runtime orchestration.')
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

/** Describes the routes of the app's controllers. The app need not run. */
export const buildOpenApiDocument = (app: INestApplication) =>
  SwaggerModule.createDocument(app, config, {
    extraModels: extraModelsOf(orchestratorErrorResponseSchema),
    standardSchemaConverter: zodToOpenApi,
  });
