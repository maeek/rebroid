import type {
  ContainerCommand,
  ContainerCommandOutput,
} from './docker-workload-containers.port';

/** Runs commands in the container a workflow is bound to. */
export interface ContainerCommandsPort {
  /** Returns what the command printed, whatever its exit code. A signal only ends the waiting. */
  run(
    command: ContainerCommand,
    options: { timeoutMs: number; signal?: AbortSignal },
  ): Promise<ContainerCommandOutput>;
}

/** Reads the log of the container a workflow is bound to. */
export interface ContainerLogsPort {
  read(options: { tail: number; signal?: AbortSignal }): Promise<string[]>;
}

declare module '../../workflow-targets/contracts/workflow-targets.port' {
  interface TargetAdapters {
    commands?: ContainerCommandsPort;
    logs?: ContainerLogsPort;
  }
}
