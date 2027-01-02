import { Injectable } from '@nestjs/common';
import { openContainerShell } from '@rebroid/engine-adapter';
import type {
  DockerContainerTerminal,
  DockerContainerTerminalPort,
} from '../../contracts/docker-container-terminal.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';

/** The shells of the containers of Rebroid's own host. */
@Injectable()
export class DockerContainerTerminalService implements DockerContainerTerminalPort {
  constructor(private readonly engine: DockerEngineService) {}

  open(
    containerId: string,
    startedAt: string,
    user: string | undefined,
    signal: AbortSignal,
    kind: 'device' | 'ordinary',
  ): Promise<DockerContainerTerminal> {
    return openContainerShell(
      this.engine.streamDocker,
      { containerId, startedAt, user, kind },
      signal,
    );
  }
}
