import { Injectable } from '@nestjs/common';
import {
  missingDeviceRuntime,
  type DeviceRuntimeObservationOptions,
  type DeviceRuntimeObservationPort,
  type DeviceRuntimeRef,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import type { DeviceRuntimeLookupPort } from '../../../device-runtime/contracts/device-runtime-lookup.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { observeRuntimeContainer } from '../utils/container-runtime-observation';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';

@Injectable()
export class DockerDeviceRuntimeObservationService
  implements DeviceRuntimeObservationPort, DeviceRuntimeLookupPort
{
  constructor(
    private readonly containers: DockerContainerLifecycleService,
    private readonly engine: DockerEngineService,
  ) {}

  async observe(
    ref: DeviceRuntimeRef,
    options?: DeviceRuntimeObservationOptions,
  ) {
    try {
      const inspect = await this.containers.inspectContainer(
        ref.runtimeId,
        options,
      );
      return observeRuntimeContainer(inspect, ref);
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return missingDeviceRuntime;
      throw error;
    }
  }

  async findRuntimeId(runtimeName: string, applicationId: string) {
    const container = await this.containers.findContainerByName(
      runtimeName,
      applicationId,
    );
    return container?.Id ?? null;
  }
}
