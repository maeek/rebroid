import { Injectable } from '@nestjs/common';
import {
  ContainerLifecycle,
  decodeDockerLogEntries,
  decodeDockerLogStream,
  EngineLogTooLargeError,
  openEngineLogs,
  readBoundedLogs,
  readNewestLogs,
} from '@rebroid/engine-adapter';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import type { DockerContainerLifecyclePort } from '../../contracts/docker-container-lifecycle.port';
import type { DeviceRuntimeLifecyclePort } from '../../../device-runtime/contracts/device-runtime-lifecycle.port';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';

@Injectable()
export class DockerContainerLifecycleService
  extends ContainerLifecycle
  implements DockerContainerLifecyclePort, DeviceRuntimeLifecyclePort
{
  constructor(engine: DockerEngineService) {
    super(engine);
  }

  getBoundedContainerLogs(
    containerId: string,
    tail: number,
    maxBytes: number,
    options?: DockerOperationOptions,
  ) {
    return this.readBoundedContainerLogs(
      containerId,
      { tail, maxBytes, timestamps: true },
      decodeDockerLogStream,
      options,
    );
  }

  getBoundedContainerLogEntries(
    containerId: string,
    options: { tail: number; maxBytes: number; since?: number },
  ) {
    return this.readBoundedContainerLogs(
      containerId,
      { ...options, timestamps: true },
      (buffer) => decodeDockerLogEntries(buffer, true),
    );
  }

  /**
   * Reads up to `tail` lines and keeps the newest that fit in `maxBytes` of text, so a long tail
   * returns fewer lines rather than failing.
   */
  getNewestContainerLogEntries(
    containerId: string,
    {
      tail,
      maxBytes,
      since,
    }: { tail: number; maxBytes: number; since?: number },
  ) {
    return this.engine.read(async () => {
      const stream = await openEngineLogs(
        this.engine,
        containerId,
        { tail, since, timestamps: true },
        AbortSignal.timeout(10_000),
      );
      return readNewestLogs(stream, maxBytes);
    }, `Read newest logs for container ${containerId}`);
  }

  private readBoundedContainerLogs<T>(
    containerId: string,
    {
      tail,
      maxBytes,
      since,
      timestamps,
    }: { tail: number; maxBytes: number; since?: number; timestamps: boolean },
    decode: (buffer: Buffer) => T,
    options?: DockerOperationOptions,
  ) {
    return this.engine.read(
      async (readSignal) => {
        const timeout = AbortSignal.timeout(5_000);
        const signal =
          options && readSignal
            ? AbortSignal.any([timeout, readSignal])
            : timeout;
        const stream = await openEngineLogs(
          this.engine,
          containerId,
          { tail, since, timestamps },
          signal,
        );
        try {
          return decode(await readBoundedLogs(stream, maxBytes));
        } catch (error) {
          if (!(error instanceof EngineLogTooLargeError)) throw error;
          throw new RequestRejectedError(
            'too_large',
            'The container log tail exceeds the read limit.',
          );
        }
      },
      `Read bounded logs for container ${containerId}`,
      options,
    );
  }
}
