import type { Duplex } from 'node:stream';

export const DOCKER_CONTAINER_TERMINAL = Symbol('DOCKER_CONTAINER_TERMINAL');

export interface DockerContainerTerminalPort {
  /**
   * `device` is an Android runtime, which has only `sh` and processes of its
   * own. An `ordinary` container opens the best shell that its image has.
   */
  open(
    containerId: string,
    startedAt: string,
    user: string | undefined,
    signal: AbortSignal,
    kind: 'device' | 'ordinary',
  ): Promise<DockerContainerTerminal>;
}

export interface DockerContainerTerminal {
  stream: Duplex;
  resize(cols: number, rows: number): Promise<void>;
  close(): Promise<number | null>;
}
