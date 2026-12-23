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

declare module '../../workflow-targets/contracts/workflow-targets.port' {
  interface TargetAdapters {
    commands?: ContainerCommandsPort;
  }
}
