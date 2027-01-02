import { Logger, Module } from '@nestjs/common';
import type { AgentLog } from '@rebroid/agent-protocol';
import { DockerErrorClassifier, useEngineLog } from '@rebroid/engine-adapter';
import { AppConfigModule } from '../../config/app-config.module';
import { MetricsModule } from '../../metrics/metrics.module';
import { SettingsModule } from '../../settings/settings.module';
import { DockerOperationSettingsController } from './controllers/docker-operation-settings.controller';
import { DockerOperationSettingsService } from './services/docker-operation-settings.service';
import { DockerEngineService } from './services/docker-engine.service';
import { DockerMetricsObserver } from './services/docker-metrics-observer.service';
import { DOCKER_ENGINE } from './docker-engine.port';
import { LOCAL_ENGINE } from '../contracts/local-engine.port';
import { ENGINE_PAGE_READS } from '../contracts/engine-page-reads.port';
import { RUNTIME_ERROR_CLASSIFIER } from '../../device-runtime/contracts/runtime-error-classifier.port';
import { LocalEngineService } from './services/local-engine.service';
import { DockerRuntimeErrorClassifier } from './services/docker-runtime-error-classifier.service';

const engineLog: AgentLog = {
  debug: (message, fields) => Logger.debug(message, fields?.context),
  info: (message, fields) => Logger.log(message, fields?.context),
  warn: (message, fields) => Logger.warn(message, fields?.context),
  error: (message, fields) => Logger.error(message, undefined, fields?.context),
};

@Module({
  imports: [AppConfigModule, MetricsModule, SettingsModule],
  controllers: [DockerOperationSettingsController],
  providers: [
    DockerErrorClassifier,
    DockerMetricsObserver,
    DockerEngineService,
    DockerOperationSettingsService,
    DockerRuntimeErrorClassifier,
    LocalEngineService,
    { provide: LOCAL_ENGINE, useExisting: LocalEngineService },
    { provide: DOCKER_ENGINE, useExisting: DockerEngineService },
    { provide: ENGINE_PAGE_READS, useExisting: DockerEngineService },
    {
      provide: RUNTIME_ERROR_CLASSIFIER,
      useExisting: DockerRuntimeErrorClassifier,
    },
  ],
  exports: [
    DockerEngineService,
    DOCKER_ENGINE,
    LOCAL_ENGINE,
    ENGINE_PAGE_READS,
    RUNTIME_ERROR_CLASSIFIER,
  ],
})
export class DockerEngineModule {
  constructor() {
    useEngineLog(engineLog);
  }
}
