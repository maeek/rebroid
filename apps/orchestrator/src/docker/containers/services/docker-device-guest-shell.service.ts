import { Injectable } from '@nestjs/common';
import type {
  DeviceGuestShellOptions,
  DeviceGuestShellPort,
} from '../../../device-runtime/contracts/device-guest-shell.port';
import { DockerContainerExecService } from './docker-container-exec.service';

/** Runs guest commands with `docker exec` in the runtime container. */
@Injectable()
export class DockerDeviceGuestShellService implements DeviceGuestShellPort {
  constructor(private readonly exec: DockerContainerExecService) {}

  run(runtimeId: string, command: string[], options?: DeviceGuestShellOptions) {
    return this.exec.execInContainer(runtimeId, command, options);
  }

  runWithOutput(
    runtimeId: string,
    command: string[],
    options?: DeviceGuestShellOptions,
  ) {
    return this.exec.execInContainerWithOutput(runtimeId, command, options);
  }
}
