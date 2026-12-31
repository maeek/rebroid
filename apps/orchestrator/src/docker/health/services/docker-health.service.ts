import { Injectable } from '@nestjs/common';
import { release } from 'node:os';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { DockerSidecarService } from '../../sidecar/services/docker-sidecar.service';
import { ServiceHealth } from '../../docker.types';
import { androidKernelNote, readKernelListings } from '../utils/android-kernel';
import { assessRuntimeSuitability } from '../utils/runtime-suitability';
import type { DockerHealthPort } from '../../contracts/docker-health.port';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import { OperationDeadlineExceededError } from '../../../common/operation-deadline';
import type { RuntimeHostCapabilitiesPort } from '../../../device-runtime/contracts/runtime-host-capabilities.port';

@Injectable()
export class DockerHealthService
  implements DockerHealthPort, RuntimeHostCapabilitiesPort
{
  /** The latest privileged device's report; unknown until one starts. */
  private adbAppRule: boolean | null = null;

  constructor(
    private readonly engine: DockerEngineService,
    private readonly sidecar: DockerSidecarService,
  ) {}

  /**
   * Checks basic Docker API reachability without inspecting any managed resource.
   */
  async dockerHealth(options?: DockerOperationOptions): Promise<ServiceHealth> {
    try {
      // Health is polled and guards every page, so it does not wait again for an engine that is known to be silent.
      await this.engine.readForPage(() => this.engine.ping(options));
      return {
        ok: true,
        status: 'healthy',
        message: 'Docker API is reachable.',
      };
    } catch (error) {
      return this.failedProbe(error);
    }
  }

  async runtimeSuitabilityHealth(
    options?: DockerOperationOptions,
  ): Promise<ServiceHealth> {
    try {
      return assessRuntimeSuitability(await this.engine.info(options), {
        adbAppRule: this.adbAppRule,
      });
    } catch (error) {
      return this.failedProbe(error);
    }
  }

  async runtimeSuitabilityNote(
    options?: DockerOperationOptions,
  ): Promise<string | null> {
    try {
      const info = await this.engine.info(options);
      const health = assessRuntimeSuitability(info, {
        adbAppRule: this.adbAppRule,
      });
      if (!health.ok) return health.message;
      // This process sees the kernel of the engine's host only when both run on the same one.
      return info.KernelVersion?.trim() === release()
        ? androidKernelNote(await readKernelListings())
        : null;
    } catch {
      return null;
    }
  }

  private failedProbe(error: unknown): ServiceHealth {
    // A slow answer means Docker is reachable but busy; it is not reported as offline.
    if (error instanceof OperationDeadlineExceededError) {
      return {
        ok: false,
        status: 'unhealthy',
        message: 'Docker API is not responding in time.',
      };
    }
    return {
      ok: false,
      status: 'offline',
      message: this.engine.errorMessage(error),
    };
  }

  recordAdbAppRule(available: boolean) {
    this.adbAppRule = available;
  }

  async displaySidecarHealth(): Promise<ServiceHealth> {
    return this.sidecar.health();
  }

  displaySidecarSummaryHealth() {
    return this.sidecar.shallowHealth();
  }
}
