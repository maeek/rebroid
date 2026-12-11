import { Module } from '@nestjs/common';
import { AppConfigModule } from '../../config/app-config.module';
import { MetricsModule } from '../../metrics/metrics.module';
import { SettingsModule } from '../../settings/settings.module';
import { DockerOperationSettingsController } from './controllers/docker-operation-settings.controller';
import { DockerOperationSettingsService } from './services/docker-operation-settings.service';
import { DockerEngineService } from './services/docker-engine.service';
import { DockerConnectionFactory } from './services/docker-connection.factory';
import { DockerErrorClassifier } from './services/docker-error-classifier.service';
import { DockerMetricsObserver } from './services/docker-metrics-observer.service';
import { DockerOperationExecutor } from './services/docker-operation-executor.service';
import { DOCKER_ENGINE } from './docker-engine.port';
import { RUNTIME_ERROR_CLASSIFIER } from '../../device-runtime/contracts/runtime-error-classifier.port';
import { DockerRuntimeErrorClassifier } from './services/docker-runtime-error-classifier.service';

@Module({
  imports: [AppConfigModule, MetricsModule, SettingsModule],
  controllers: [DockerOperationSettingsController],
  providers: [
    DockerConnectionFactory,
    DockerErrorClassifier,
    DockerMetricsObserver,
    DockerOperationExecutor,
    DockerEngineService,
    DockerOperationSettingsService,
    DockerRuntimeErrorClassifier,
    { provide: DOCKER_ENGINE, useExisting: DockerEngineService },
    {
      provide: RUNTIME_ERROR_CLASSIFIER,
      useExisting: DockerRuntimeErrorClassifier,
    },
  ],
  exports: [DockerEngineService, DOCKER_ENGINE, RUNTIME_ERROR_CLASSIFIER],
})
export class DockerEngineModule {}
