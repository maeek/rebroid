import type {
  EngineSecurity,
  HostKernel,
} from '@rebroid/engine-adapter/contracts';

export type { HostKernel };

export const DOCKER_ENGINE_SECURITY = Symbol('DOCKER_ENGINE_SECURITY');

export interface HostEngineSecurity {
  id: string;
  name: string;
  /** False when the agent or its engine does not answer. */
  answers: boolean;
  /** Null when the host does not answer, and for an agent that is too old to say. */
  security: EngineSecurity | null;
}

/** What the security audit reads of the hosts with a container engine. */
export interface DockerEngineSecurityPort {
  /** The kernel that Rebroid itself runs on. */
  ownKernel(): Promise<HostKernel>;
  /** The hosts whose agent serves an engine, by name. None while Docker is off. */
  otherHosts(): Promise<HostEngineSecurity[]>;
}
