import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { stat } from 'node:fs/promises';
import { isMissingFileError } from '../../../common/errno';
import { OperationDeadline } from '../../../common/operation-deadline';
import type { FeatureSupport } from '../../../feature-flags/contracts/feature-support-probe';
import {
  ANDROID_FEATURE,
  DOCKER_FEATURE,
} from '../../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { DockerHealthService } from './docker-health.service';

/** How long the engine may take to answer a support check. */
const PING_DEADLINE_MS = 3_000;

/**
 * Reports whether the deployment provides Docker: the configured socket exists and is a socket, and the engine
 * answers. Android has no probe of its own beyond a note on runtime suitability, such as a rootless engine or
 * Docker Desktop; it is unsupported while Docker is.
 */
@Injectable()
export class DockerFeatureSupportService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly unregister: (() => void)[] = [];

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly engine: DockerEngineService,
    private readonly health: DockerHealthService,
  ) {}

  onModuleInit() {
    this.unregister.push(
      this.features.registerSupportProbe({
        features: [DOCKER_FEATURE],
        probe: (signal) => this.dockerSupport(signal),
      }),
      this.features.registerSupportProbe({
        features: [ANDROID_FEATURE],
        probe: (signal) => this.androidSupport(signal),
      }),
    );
  }

  onModuleDestroy() {
    for (const unregister of this.unregister.splice(0)) unregister();
  }

  async dockerSupport(signal: AbortSignal): Promise<FeatureSupport> {
    const socketPath = this.engine.localSocketPath;
    if (socketPath) {
      try {
        if (!(await stat(socketPath)).isSocket())
          return {
            status: 'missing',
            message: `${socketPath} is not a socket. Mount the Docker socket there.`,
          };
      } catch (error) {
        return {
          status: 'missing',
          message: isMissingFileError(error)
            ? `Docker socket not found at ${socketPath}. Mount the Docker socket there.`
            : `Docker socket at ${socketPath} cannot be read.`,
        };
      }
    }
    try {
      await this.engine.ping({
        signal,
        deadline: new OperationDeadline(PING_DEADLINE_MS),
      });
      return { status: 'available', message: 'Docker engine answers.' };
    } catch {
      return {
        status: 'unreachable',
        message: socketPath
          ? 'Docker socket found, but the engine is not responding.'
          : 'Docker engine is not responding.',
      };
    }
  }

  async androidSupport(signal: AbortSignal): Promise<FeatureSupport> {
    // An unsuitable runtime still starts devices in many setups, so it is a note, not unsupported.
    const note = await this.health.runtimeSuitabilityNote({
      signal,
      deadline: new OperationDeadline(PING_DEADLINE_MS),
    });
    return { status: 'available', message: note ?? '' };
  }
}
