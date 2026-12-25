import type Dockerode from 'dockerode';
import type { Readable } from 'node:stream';

export const DOCKER_IMAGE_RUNTIME = Symbol('DOCKER_IMAGE_RUNTIME');

export interface DockerImageBuildRequest {
  context: Readable;
  targetImage: string;
  operationName:
    | 'container_image_build'
    | 'container_image_gapps_patch'
    | 'container_image_gapps_worker_image'
    | 'sidecar_build';
  description: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (message: string, kind: 'output' | 'status' | 'error') => void;
}

export type DockerImagePullPhase =
  'contacting-registry' | 'transferring-layers' | 'registering';

export interface DockerImagePullOptions {
  /**
   * Tag the image as one Rebroid manages, so it shows in the image library.
   * Default true; images Rebroid runs for itself pass false.
   */
  managed?: boolean;
  timeoutMs?: number;
}

export interface DockerImageRuntimePort {
  imageExists(image: string): Promise<boolean>;
  inspectImage(image: string): Promise<Dockerode.ImageInspectInfo>;
  /** The build steps of an image the engine has, the newest first. */
  imageHistory(image: string): Promise<string[]>;
  ensureImage(image: string): Promise<void>;
  pullImage(
    image: string,
    onProgress?: (message: string) => void,
    onPhase?: (phase: DockerImagePullPhase) => void,
    options?: DockerImagePullOptions,
  ): Promise<void>;
  buildImage(request: DockerImageBuildRequest): Promise<void>;
}
