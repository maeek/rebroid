import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { OperationDeadline } from '../../common/operation-deadline';
import {
  DOCKER_HEALTH,
  type DockerHealthPort,
} from '../../docker/contracts/docker-health.port';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../../docker/contracts/local-engine.port';
import type { FeatureSupport } from '../../feature-flags/contracts/feature-support-probe';
import { ANDROID_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';

/** How long the engine may take to describe itself. */
const INFO_DEADLINE_MS = 3_000;

/**
 * Android devices run on the engine of Rebroid's own server, so Docker through an agent is not enough. Adds a note on
 * runtime suitability, such as a rootless engine, Docker Desktop or a kernel without binder.
 */
@Injectable()
export class AndroidFeatureSupportService
  implements OnModuleInit, OnModuleDestroy
{
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    @Inject(DOCKER_HEALTH) private readonly docker: DockerHealthPort,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerSupportProbe({
      features: [ANDROID_FEATURE],
      probe: (signal) => this.support(signal),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  async support(signal: AbortSignal): Promise<FeatureSupport> {
    const engine = await this.localEngine.requirement();
    if (engine.status !== 'available') return engine;
    // An unsuitable runtime still starts devices in many setups, so it is a note, not unsupported.
    const note = await this.docker.runtimeSuitabilityNote({
      signal,
      deadline: new OperationDeadline(INFO_DEADLINE_MS),
    });
    return note
      ? { status: 'available', message: note, warning: true }
      : { status: 'available', message: '' };
  }
}
