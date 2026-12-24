import type Dockerode from 'dockerode';

/**
 * What the process that reaches the engine never lets anybody change. Each
 * method answers with the reason for a refusal, or null.
 */
export interface EngineGuard {
  /** Before a container is started, stopped or removed. */
  container(inspect: Dockerode.ContainerInspectInfo): string | null;
  networkDetach(
    network: Dockerode.NetworkInspectInfo,
    container: Dockerode.ContainerInspectInfo,
  ): string | null;
  /** Before every change of a resource with these labels. */
  labelled(labels: Readonly<Record<string, string>>): string | null;
}
