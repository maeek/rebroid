import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DockerErrorClassifier, LocalEngine } from '@rebroid/engine-adapter';
import { hostname } from 'node:os';
import { DockerEngineConfigService } from '../../../config/docker-engine-config.service';
import { MetricsService } from '../../../metrics/metrics.service';
import type { EnginePageReadsPort } from '../../contracts/engine-page-reads.port';
import type { DockerEnginePort } from '../docker-engine.port';
import { DockerMetricsObserver } from './docker-metrics-observer.service';

/** Shorter than what the supervisor gives the orchestrator to end. */
const drainMs = 45_000;

/** The engine of the host Rebroid runs on. */
@Injectable()
export class DockerEngineService
  extends LocalEngine
  implements DockerEnginePort, EnginePageReadsPort, OnModuleDestroy
{
  constructor(
    config: ConfigService,
    metrics: MetricsService = new MetricsService(),
    engineConfig: DockerEngineConfigService = new DockerEngineConfigService(
      config,
    ),
    observer: DockerMetricsObserver = new DockerMetricsObserver(
      metrics,
      new DockerErrorClassifier(),
    ),
  ) {
    super({
      dockerHost: process.env.DOCKER_HOST,
      socketPath: engineConfig.socketPath,
      requestTimeoutMs: engineConfig.requestTimeoutMs,
      limits: {
        maxConcurrentReads: engineConfig.maxConcurrentReads,
        maxConcurrentLongOperations: engineConfig.maxConcurrentLongOperations,
        slowRequestWarningMs: engineConfig.slowRequestWarningMs,
        longOperationTimeoutMs: engineConfig.longOperationTimeoutMs,
      },
      resourcePrefix: engineConfig.resourcePrefix,
      hostname: hostname(),
      observer,
    });
  }

  async onModuleDestroy() {
    // A container that is being replaced may be off right now.
    await this.drain(drainMs);
    this.stop();
  }
}
