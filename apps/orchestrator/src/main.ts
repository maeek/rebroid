import { ConfigService } from '@nestjs/config';
import websocket from '@fastify/websocket';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { BACKUP_SETUP_ELIGIBILITY } from './backups/contracts/backup-setup-eligibility.port';
import { BackupFilesService } from './backups/files/backup-files.service';
import { BackupTransferAuthorizationService } from './backups/transfer/backup-transfer-authorization.service';
import { StoragePoolLifecycleService } from './virtual-machines/lifecycle/storage-pool-lifecycle.service';
import { VolumeUploadAuthorizationService } from './virtual-machines/transfer/volume-upload-authorization.service';
import { registerVolumeUploadRoutes } from './virtual-machines/transfer/volume-upload-routes';
import { registerBackupTransferRoutes } from './backups/transfer/backup-transfer-routes';
import { INSTANCE_ADMISSION } from './instance-admission/contracts/instance-admission.port';
import { OrchestratorErrorResponseDto } from './common/errors/error-response.dto';
import { AutomationRunEventStreamService } from './automations/events/automation-run-event-stream.service';
import { registerDockerTerminalWebSocket } from './docker-maintenance/containers/controllers/docker-terminal-websocket';
import { DockerTerminalAuthorizationService } from './docker-maintenance/containers/services/docker-terminal-authorization.service';
import { DockerTerminalSessionService } from './docker-maintenance/containers/services/docker-terminal-session.service';
import { websocketMaxPayload } from './common/websocket-frame-limit';
import {
  configureFastifyPlatform,
  createOrchestratorApplication,
} from './platform/http-platform';
import { secretHeaderName } from './security/shared-secret.guard';
import { registerConsoleSessionWebSocket } from './virtual-machines/console/sessions/console-session-websocket';
import { ConsoleSessionService } from './virtual-machines/console/sessions/console-session.service';
import { VirtualMachineStreamMessageDto } from './virtual-machines/dto/inventory-stream.dto';
import { VirtualMachineEventStreamService } from './virtual-machines/stream/virtual-machine-event-stream.service';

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
      extraModels: [
        OrchestratorErrorResponseDto,
        VirtualMachineStreamMessageDto,
      ],
    });
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  const fastify = app.getHttpAdapter().getInstance();
  await fastify.register(websocket, {
    options: { maxPayload: websocketMaxPayload },
  });
  app.get(AutomationRunEventStreamService).register(fastify);
  app.get(VirtualMachineEventStreamService).register(fastify);
  registerConsoleSessionWebSocket(fastify, app.get(ConsoleSessionService));
  registerDockerTerminalWebSocket(
    fastify,
    app.get(DockerTerminalAuthorizationService),
    app.get(DockerTerminalSessionService),
  );
  await registerBackupTransferRoutes(fastify, {
    authorization: app.get(BackupTransferAuthorizationService),
    files: app.get(BackupFilesService),
    admission: app.get(INSTANCE_ADMISSION),
    setupEligibility: app.get(BACKUP_SETUP_ELIGIBILITY),
  });
  await registerVolumeUploadRoutes(fastify, {
    authorization: app.get(VolumeUploadAuthorizationService),
    pools: app.get(StoragePoolLifecycleService),
  });
  app.enableShutdownHooks();

  const port = config.getOrThrow<number>('app.port');
  await app.listen(port, config.getOrThrow<string>('app.bindHost'));
}

void bootstrap();
